-- Formas de pagamento: cartão de crédito recorrente (token do provedor), boleto e PIX.
-- Estrutura preparada para o Banco Efí, SEM conexão: confirmações automáticas só existem como simulação na
-- empresa de demonstração. Pagamentos reais seguem pela conferência manual atual até a integração ser autorizada.

-- 1) Empresa de demonstração identificada no banco (a empresa real nunca pode ser marcada).
alter table public.tenants add column if not exists is_demo boolean not null default false;
update public.tenants set is_demo = true where slug = 'auditoria-teste' and not is_demo;
alter table public.tenants drop constraint if exists tenants_real_not_demo;
alter table public.tenants add constraint tenants_real_not_demo check (not (is_demo and slug = 'rastrek-oeste'));

-- 2) Configuração por empresa (Financeiro → Formas de pagamento). R$ 5,00 no boleto: parâmetro inicial de
--    demonstração, pendente de aprovação do proprietário (rules_approved = false).
alter table public.tenant_settings add column if not exists payment_settings jsonb not null default
  '{"preferred":"cartao","methods":{"cartao":{"enabled":true,"fee_bp":0,"fee_fixed_cents":0},"boleto":{"enabled":true,"fee_bp":0,"fee_fixed_cents":0},"pix":{"enabled":true,"fee_bp":0,"fee_fixed_cents":0}},"rules":[{"method":"boleto","category_id":null,"tier":null,"kind":"fixed","value":500}],"rules_approved":false,"retry":{"max_attempts":3,"interval_days":3},"boleto_days_before":5,"gateway":"none"}'::jsonb;

-- 3) Forma escolhida na contratação.
alter table public.quotes add column if not exists payment_method text check (payment_method in ('cartao','boleto','pix'));

-- 4) Cobranças: dados do provedor, boleto e tentativas.
alter table public.payments add column if not exists provider_ref text;
alter table public.payments add column if not exists boleto_line text;
alter table public.payments add column if not exists boleto_issued_at timestamptz;
alter table public.payments add column if not exists attempts int not null default 0;
alter table public.payments add column if not exists last_attempt_status text check (last_attempt_status in ('approved','declined','error'));
alter table public.payments add column if not exists last_attempt_at timestamptz;
alter table public.payments add column if not exists last_attempt_reason text;
alter table public.payments add column if not exists next_retry_at date;
alter table public.payments add column if not exists simulated boolean not null default false;

-- 5) Assinatura recorrente (uma por proposta). Somente o token do provedor é guardado: nunca número completo nem CVV.
create table if not exists public.payment_subscriptions (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  quote_id uuid not null unique references public.quotes(id) on delete restrict,
  customer_id uuid references public.customers(id) on delete set null,
  method text not null check (method in ('cartao','boleto','pix')),
  status text not null default 'pending' check (status in ('pending','active','past_due','cancelled')),
  provider text not null check (provider in ('demo','efi')),
  card_token text check (card_token is null or card_token !~ '[0-9]{12,}'),
  card_brand text,
  card_last4 text check (card_last4 is null or card_last4 ~ '^[0-9]{4}$'),
  card_exp_month int check (card_exp_month between 1 and 12),
  card_exp_year int,
  card_holder text,
  authorized_at timestamptz,
  card_updated_at timestamptz,
  failed_count int not null default 0,
  last_failure_reason text,
  simulated boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists payment_subscriptions_tenant_idx on public.payment_subscriptions(tenant_id, status);

create table if not exists public.payment_attempts (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  payment_id uuid not null references public.payments(id) on delete cascade,
  subscription_id uuid references public.payment_subscriptions(id) on delete set null,
  method text not null check (method in ('cartao','boleto','pix')),
  amount_cents bigint not null,
  status text not null check (status in ('approved','declined','error','issued')),
  reason text,
  provider_ref text,
  simulated boolean not null default false,
  created_at timestamptz not null default now()
);
create index if not exists payment_attempts_payment_idx on public.payment_attempts(payment_id, created_at desc);
create index if not exists payment_attempts_tenant_idx on public.payment_attempts(tenant_id, created_at desc);

alter table public.payment_subscriptions enable row level security;
alter table public.payment_attempts enable row level security;
revoke all on public.payment_subscriptions from anon, authenticated;
revoke all on public.payment_attempts from anon, authenticated;
-- O token do cartão não é legível pelo painel: somente o servidor o usa para cobrar.
grant select (id, tenant_id, quote_id, customer_id, method, status, provider, card_brand, card_last4, card_exp_month, card_exp_year, card_holder,
  authorized_at, card_updated_at, failed_count, last_failure_reason, simulated, created_at, updated_at) on public.payment_subscriptions to authenticated;
grant select on public.payment_attempts to authenticated;
drop policy if exists ro_paysub_sel on public.payment_subscriptions;
create policy ro_paysub_sel on public.payment_subscriptions for select to authenticated using (public.has_role(tenant_id, '{owner,financial}'));
drop policy if exists ro_payatt_sel on public.payment_attempts;
create policy ro_payatt_sel on public.payment_attempts for select to authenticated using (public.has_role(tenant_id, '{owner,financial}'));

-- 6) Confirmação pelo provedor (somente o servidor). Simulação: apenas na empresa de demonstração.
--    Recebimento real automático: exige payment_settings.gateway_live = true, que nenhuma tela habilita.
create or replace function public.gateway_confirm_payment(p_payment uuid, p_ref text, p_simulated boolean)
returns void language plpgsql security definer set search_path = public as $$
declare v public.payments; v_demo boolean; v_live boolean; v_inst_addr text;
begin
  select * into v from public.payments where id = p_payment for update;
  if not found then raise exception 'Pagamento não encontrado'; end if;
  if v.status in ('approved','waived','cancelled') then return; end if; -- idempotente (aviso repetido do provedor)
  select is_demo into v_demo from public.tenants where id = v.tenant_id;
  select coalesce((payment_settings->>'gateway_live')::boolean, false) into v_live from public.tenant_settings where tenant_id = v.tenant_id;
  if coalesce(p_simulated, true) and not coalesce(v_demo, false) then raise exception 'Confirmação simulada só é permitida na empresa de demonstração'; end if;
  if not coalesce(p_simulated, true) and not v_live then raise exception 'Recebimento automático não habilitado'; end if;
  perform set_config('app.bypass', 'on', true);
  update public.payments set status = 'approved', bank_confirmed_at = now(), approved_at = now(), provider_ref = coalesce(p_ref, provider_ref),
    simulated = coalesce(p_simulated, true), last_attempt_status = 'approved', last_attempt_at = now(), last_attempt_reason = null, next_retry_at = null
  where id = p_payment;
  if v.kind = 'adhesion' then
    update public.quotes set payment_status = 'approved', installation_status = 'to_schedule', pipeline_stage = 'instalacao', quote_status = 'won'
    where id = v.quote_id;
    select concat_ws(', ', c.address_street || ' ' || coalesce(c.address_number,''), c.address_district, c.address_city || '/' || c.address_state)
      into v_inst_addr from public.customers c where c.id = v.customer_id;
    insert into public.installations(tenant_id, quote_id, customer_id, address)
    values (v.tenant_id, v.quote_id, v.customer_id, v_inst_addr) on conflict (quote_id) do nothing;
  end if;
  perform set_config('app.bypass', 'off', true);
  perform public.log_event(v.quote_id, 'payment_approved',
    case when coalesce(p_simulated, true) then 'Pagamento confirmado pelo provedor (SIMULAÇÃO — sem valor financeiro)' else 'Pagamento confirmado pelo provedor' end,
    jsonb_build_object('payment_id', p_payment, 'kind', v.kind, 'installment', v.installment, 'method', v.method, 'provider_ref', p_ref, 'simulated', coalesce(p_simulated, true)));
end $$;
revoke all on function public.gateway_confirm_payment(uuid, text, boolean) from public, anon, authenticated;

-- 7) Cobrança individual por veículo: as mensalidades herdam a forma de pagamento escolhida na contratação.
create or replace function public.bill_vehicle(p_vehicle uuid) returns int
language plpgsql security definer set search_path = public as $$
declare v public.vehicles; q public.quotes; d date; v_due int; v_first date; amt bigint; n int; i int; tag text; m text;
begin
  select * into v from public.vehicles where id = p_vehicle;
  if not found or v.quote_id is null or v.status <> 'active' then return 0; end if;
  select * into q from public.quotes where id = v.quote_id;
  if q.term_months is null or q.payment_status <> 'approved' then return 0; end if;
  if exists (select 1 from public.payments where vehicle_id = v.id and kind = 'monthly') then return 0; end if;
  m := coalesce(q.payment_method, 'pix');
  d := coalesce((v.installed_at at time zone 'America/Bahia')::date, current_date);
  v_due := nullif(q.contract_data->>'due_day', '')::int;
  if v_due is null or not (v_due = any (coalesce((select due_days from public.tenant_settings where tenant_id = q.tenant_id), '{1,5,10,15,20,25,30}'))) then
    v_due := least(extract(day from d)::int, 30);
  end if;
  v_first := public.first_charge_date(d, v_due);
  if q.billing_start_month is not null and q.billing_start_month > v_first then v_first := public.due_date_in(q.billing_start_month, v_due); end if;
  select count(*) into n from public.vehicles where quote_id = q.id and status <> 'inactive';
  amt := coalesce(v.monthly_cents, round(coalesce(q.monthly_total_cents, 0)::numeric / greatest(n, 1)));
  tag := left(regexp_replace(q.code, '[^A-Za-z0-9]', '', 'g'), 11) || upper(left(replace(v.id::text, '-', ''), 6));
  insert into public.payments(tenant_id, quote_id, customer_id, vehicle_id, kind, installment, amount_cents, due_date, status, notes, method)
  values (q.tenant_id, q.id, q.customer_id, v.id, 'monthly', 1, 0, d, 'waived',
          'Primeira mensalidade grátis — ' || coalesce(v.plate, v.nickname, v.category_name, 'veículo'), m)
  on conflict do nothing;
  for i in 2..q.term_months loop
    insert into public.payments(tenant_id, quote_id, customer_id, vehicle_id, kind, installment, amount_cents, due_date, txid, notes, method)
    values (q.tenant_id, q.id, q.customer_id, v.id, 'monthly', i, amt,
            public.due_date_in((date_trunc('month', v_first) + make_interval(months => i - 2))::date, v_due),
            left(tag || 'M' || i, 25), coalesce(v.plate, v.nickname, v.category_name), m)
    on conflict do nothing;
  end loop;
  return q.term_months;
end $$;
revoke all on function public.bill_vehicle(uuid) from public, anon, authenticated;
