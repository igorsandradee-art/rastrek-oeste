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

-- 2b) Aprovação do proprietário (29/12/2026): diferença de R$ 5,00 por veículo no boleto aprovada para a Rastrek Oeste.
--     Só marca como aprovada se a regra ainda for exatamente a proposta (+500 centavos fixos no boleto); não altera outras regras.
update public.tenant_settings s set payment_settings = jsonb_set(s.payment_settings, '{rules_approved}', 'true'::jsonb)
  from public.tenants t
 where t.id = s.tenant_id and t.slug = 'rastrek-oeste'
   and s.payment_settings->'rules' = '[{"kind":"fixed","tier":null,"value":500,"method":"boleto","category_id":null}]'::jsonb
   and coalesce((s.payment_settings->>'rules_approved')::boolean, false) = false;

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

-- 8) PIX automático (cobrança gerada pelo provedor: QR Code + Copia e Cola), estorno e régua de inadimplência.
alter table public.payments add column if not exists pix_payload text;
alter table public.payments add column if not exists pix_issued_at timestamptz;
alter table public.payments add column if not exists refunded_at timestamptz;
alter table public.payments add column if not exists dunning_stage text check (dunning_stage in ('notice','suspension','rescission'));
alter table public.payments drop constraint if exists payments_status_check;
alter table public.payments add constraint payments_status_check check (status in ('awaiting','proof_received','in_review','approved','rejected','waived','cancelled','refunded'));
alter table public.payment_attempts drop constraint if exists payment_attempts_status_check;
alter table public.payment_attempts add constraint payment_attempts_status_check check (status in ('approved','declined','error','issued','refunded','duplicate'));

-- 9) Avisos do provedor (webhook): cada evento é processado uma única vez (prevenção de duplicidade).
create table if not exists public.payment_webhook_events (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid references public.tenants(id) on delete cascade,
  provider text not null check (provider in ('demo','efi')),
  event_id text not null,
  type text not null,
  payment_id uuid references public.payments(id) on delete set null,
  outcome text not null,
  simulated boolean not null default true,
  received_at timestamptz not null default now(),
  unique (provider, event_id)
);
alter table public.payment_webhook_events enable row level security;
revoke all on public.payment_webhook_events from anon, authenticated;
grant select on public.payment_webhook_events to authenticated;
drop policy if exists ro_pwe_sel on public.payment_webhook_events;
create policy ro_pwe_sel on public.payment_webhook_events for select to authenticated using (public.has_role(tenant_id, '{owner,financial}'));

-- 10) Estorno confirmado pelo provedor (somente o servidor; simulação só na empresa de demonstração).
create or replace function public.gateway_refund_payment(p_payment uuid, p_ref text, p_simulated boolean)
returns void language plpgsql security definer set search_path = public as $$
declare v public.payments; v_demo boolean; v_live boolean;
begin
  select * into v from public.payments where id = p_payment for update;
  if not found then raise exception 'Pagamento não encontrado'; end if;
  if v.status = 'refunded' then return; end if;
  if v.status <> 'approved' then raise exception 'Somente pagamentos aprovados podem ser estornados'; end if;
  select is_demo into v_demo from public.tenants where id = v.tenant_id;
  select coalesce((payment_settings->>'gateway_live')::boolean, false) into v_live from public.tenant_settings where tenant_id = v.tenant_id;
  if coalesce(p_simulated, true) and not coalesce(v_demo, false) then raise exception 'Estorno simulado só é permitido na empresa de demonstração'; end if;
  if not coalesce(p_simulated, true) and not v_live then raise exception 'Recebimento automático não habilitado'; end if;
  perform set_config('app.bypass', 'on', true);
  update public.payments set status = 'refunded', refunded_at = now() where id = p_payment;
  perform set_config('app.bypass', 'off', true);
  perform public.log_event(v.quote_id, 'payment_refunded',
    case when coalesce(p_simulated, true) then 'Estorno confirmado pelo provedor (SIMULAÇÃO)' else 'Estorno confirmado pelo provedor' end,
    jsonb_build_object('payment_id', p_payment, 'kind', v.kind, 'installment', v.installment, 'provider_ref', p_ref));
end $$;
revoke all on function public.gateway_refund_payment(uuid, text, boolean) from public, anon, authenticated;

-- 11) Ficha do cliente: cancelamento de serviço por veículo e devolução do equipamento em comodato.
alter table public.vehicles add column if not exists cancelled_at timestamptz;
alter table public.vehicles add column if not exists cancel_reason text;
alter table public.vehicles add column if not exists equipment_returned_at timestamptz;

create or replace function public.staff_cancel_vehicle(p_vehicle uuid, p_reason text, p_returned boolean)
returns int language plpgsql security definer set search_path = public as $$
declare v public.vehicles; n int;
begin
  select * into v from public.vehicles where id = p_vehicle for update;
  if not found then raise exception 'Veículo não encontrado'; end if;
  if not public.has_role(v.tenant_id, '{owner,commercial}') then raise exception 'permission denied' using errcode = '42501'; end if;
  if v.status = 'inactive' then raise exception 'Serviço já cancelado'; end if;
  if length(coalesce(trim(p_reason), '')) < 3 then raise exception 'Informe o motivo do cancelamento'; end if;
  perform set_config('app.bypass', 'on', true);
  -- Somente parcelas futuras em aberto são canceladas; as vencidas continuam devidas.
  update public.payments set status = 'cancelled', notes = coalesce(notes, '') || ' — cancelada com o serviço'
   where vehicle_id = v.id and kind = 'monthly' and status = 'awaiting' and due_date >= current_date;
  get diagnostics n = row_count;
  perform set_config('app.bypass', 'off', true);
  update public.vehicles set status = 'inactive', cancelled_at = now(), cancel_reason = left(trim(p_reason), 300),
    equipment_returned_at = case when p_returned then now() else equipment_returned_at end where id = v.id;
  if p_returned then
    update public.equipment_stock set status = 'returned', updated_at = now() where tenant_id = v.tenant_id and vehicle_id = v.id;
  end if;
  if v.quote_id is not null then perform public.log_event(v.quote_id, 'vehicle_cancelled',
    'Serviço cancelado: ' || coalesce(v.plate, v.nickname, v.id::text) || ' (' || left(trim(p_reason), 120) || '); ' || n || ' mensalidade(s) futura(s) cancelada(s); equipamento ' ||
    case when p_returned then 'devolvido' else 'em comodato, devolução pendente' end, null); end if;
  return n;
end $$;
revoke all on function public.staff_cancel_vehicle(uuid, text, boolean) from public, anon;
grant execute on function public.staff_cancel_vehicle(uuid, text, boolean) to authenticated;

create or replace function public.staff_equipment_return(p_vehicle uuid)
returns void language plpgsql security definer set search_path = public as $$
declare v public.vehicles;
begin
  select * into v from public.vehicles where id = p_vehicle for update;
  if not found then raise exception 'Veículo não encontrado'; end if;
  if not public.has_role(v.tenant_id, '{owner,commercial,installer}') then raise exception 'permission denied' using errcode = '42501'; end if;
  if v.status <> 'inactive' then raise exception 'Cancele o serviço antes de registrar a devolução'; end if;
  if v.equipment_returned_at is not null then return; end if;
  update public.vehicles set equipment_returned_at = now() where id = v.id;
  update public.equipment_stock set status = 'returned', updated_at = now() where tenant_id = v.tenant_id and vehicle_id = v.id;
  if v.quote_id is not null then perform public.log_event(v.quote_id, 'equipment_returned', 'Equipamento devolvido: ' || coalesce(v.plate, v.nickname, v.id::text), null); end if;
end $$;
revoke all on function public.staff_equipment_return(uuid) from public, anon;
grant execute on function public.staff_equipment_return(uuid) to authenticated;

-- 12) Agenda do instalador: somente nome, telefone e código das instalações atribuídas a ele (sem acesso ao cadastro completo).
create or replace function public.my_installation_jobs()
returns table (installation_id uuid, client_name text, phone text, quote_code text)
language sql stable security definer set search_path = public as $$
  select i.id, coalesce(nullif(q.company_name, ''), q.contact_name), q.whatsapp, q.code
  from public.installations i join public.quotes q on q.id = i.quote_id
  where i.installer_user_id = auth.uid() and public.has_role(i.tenant_id, '{installer}') and i.status in ('to_schedule','scheduled')
$$;
revoke all on function public.my_installation_jobs() from public, anon;
grant execute on function public.my_installation_jobs() to authenticated;

-- 13) Modelo definitivo (29/12/2026): adesão independente das mensalidades + mensalidades no cartão PARCELADO.
--     A adesão tem forma própria (PIX, boleto ou cartão à vista). Mensalidades no cartão: depois da adesão confirmada,
--     uma compra parcelada com o valor integral das mensalidades pagas (sem adesão e sem a 1ª grátis) compromete o limite;
--     não há cobrança recorrente sobre o valor parcelado. Capacidades do provedor (parcelas, carência, repasse) pendentes de confirmação.
alter table public.quotes add column if not exists adhesion_method text check (adhesion_method in ('cartao','boleto','pix'));

create table if not exists public.card_installment_plans (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  quote_id uuid not null references public.quotes(id) on delete restrict,
  status text not null check (status in ('authorized','declined','insufficient_limit','error','partially_refunded','refunded')),
  installments int not null check (installments between 1 and 36),
  installment_cents bigint not null check (installment_cents >= 0),
  total_cents bigint not null check (total_cents >= 0),
  fee_cents bigint not null default 0,
  net_cents bigint not null default 0,
  term_months int not null,
  first_installment_days int,
  provider text not null check (provider in ('demo','efi')),
  provider_ref text,
  reason text,
  card_token text check (card_token is null or card_token !~ '[0-9]{12,}'),
  card_brand text,
  card_last4 text check (card_last4 is null or card_last4 ~ '^[0-9]{4}$'),
  authorized_at timestamptz,
  refund_requested_cents bigint not null default 0,
  refunded_cents bigint not null default 0,
  simulated boolean not null default true,
  created_at timestamptz not null default now(),
  check (total_cents = installment_cents * installments)
);
-- Uma única compra parcelada válida por contratação (impede autorização em duplicidade, inclusive cliques simultâneos).
create unique index if not exists card_plan_one_active on public.card_installment_plans(quote_id) where status in ('authorized','partially_refunded');
create index if not exists card_plan_tenant_idx on public.card_installment_plans(tenant_id, created_at desc);
alter table public.card_installment_plans enable row level security;
revoke all on public.card_installment_plans from anon, authenticated;
grant select (id, tenant_id, quote_id, status, installments, installment_cents, total_cents, fee_cents, net_cents, term_months, first_installment_days, provider,
  provider_ref, reason, card_brand, card_last4, authorized_at, refund_requested_cents, refunded_cents, simulated, created_at) on public.card_installment_plans to authenticated;
drop policy if exists ro_cardplan_sel on public.card_installment_plans;
create policy ro_cardplan_sel on public.card_installment_plans for select to authenticated using (public.has_role(tenant_id, '{owner,financial}'));

-- Parcelas mensais cobertas pela compra parcelada: registro por veículo, sem cobrança (status próprio, não é dinheiro recebido).
alter table public.payments drop constraint if exists payments_status_check;
alter table public.payments add constraint payments_status_check check (status in ('awaiting','proof_received','in_review','approved','rejected','waived','cancelled','refunded','card_plan'));

-- Confirmação da adesão: com mensalidades no cartão, a instalação só é liberada depois da autorização do parcelado.
create or replace function public.gateway_confirm_payment(p_payment uuid, p_ref text, p_simulated boolean)
returns void language plpgsql security definer set search_path = public as $$
declare v public.payments; v_demo boolean; v_live boolean; v_inst_addr text; v_card boolean;
begin
  select * into v from public.payments where id = p_payment for update;
  if not found then raise exception 'Pagamento não encontrado'; end if;
  if v.status in ('approved','waived','cancelled','card_plan') then return; end if; -- idempotente (aviso repetido do provedor)
  select is_demo into v_demo from public.tenants where id = v.tenant_id;
  select coalesce((payment_settings->>'gateway_live')::boolean, false) into v_live from public.tenant_settings where tenant_id = v.tenant_id;
  if coalesce(p_simulated, true) and not coalesce(v_demo, false) then raise exception 'Confirmação simulada só é permitida na empresa de demonstração'; end if;
  if not coalesce(p_simulated, true) and not v_live then raise exception 'Recebimento automático não habilitado'; end if;
  perform set_config('app.bypass', 'on', true);
  update public.payments set status = 'approved', bank_confirmed_at = now(), approved_at = now(), provider_ref = coalesce(p_ref, provider_ref),
    simulated = coalesce(p_simulated, true), last_attempt_status = 'approved', last_attempt_at = now(), last_attempt_reason = null, next_retry_at = null
  where id = p_payment;
  if v.kind = 'adhesion' then
    select payment_method = 'cartao' and not exists (select 1 from public.card_installment_plans p where p.quote_id = v.quote_id and p.status in ('authorized','partially_refunded'))
      into v_card from public.quotes where id = v.quote_id;
    update public.quotes set payment_status = 'approved', quote_status = 'won',
      installation_status = case when v_card then installation_status else 'to_schedule' end,
      pipeline_stage = case when v_card then 'pagamento' else 'instalacao' end
    where id = v.quote_id;
    if not v_card then
      select concat_ws(', ', c.address_street || ' ' || coalesce(c.address_number,''), c.address_district, c.address_city || '/' || c.address_state)
        into v_inst_addr from public.customers c where c.id = v.customer_id;
      insert into public.installations(tenant_id, quote_id, customer_id, address)
      values (v.tenant_id, v.quote_id, v.customer_id, v_inst_addr) on conflict (quote_id) do nothing;
    end if;
  end if;
  perform set_config('app.bypass', 'off', true);
  perform public.log_event(v.quote_id, 'payment_approved',
    case when coalesce(p_simulated, true) then 'Pagamento confirmado pelo provedor (SIMULAÇÃO — sem valor financeiro)' else 'Pagamento confirmado pelo provedor' end,
    jsonb_build_object('payment_id', p_payment, 'kind', v.kind, 'installment', v.installment, 'method', v.method, 'provider_ref', p_ref, 'simulated', coalesce(p_simulated, true)));
end $$;
revoke all on function public.gateway_confirm_payment(uuid, text, boolean) from public, anon, authenticated;

-- Parcelado autorizado pelo provedor (somente o servidor): libera a instalação e marca as parcelas mensais como cobertas.
create or replace function public.gateway_card_plan_authorized(p_plan uuid)
returns void language plpgsql security definer set search_path = public as $$
declare pl public.card_installment_plans; q public.quotes; v_demo boolean; v_live boolean; v_addr text;
begin
  select * into pl from public.card_installment_plans where id = p_plan;
  if not found or pl.status <> 'authorized' then raise exception 'Parcelamento não autorizado'; end if;
  select is_demo into v_demo from public.tenants where id = pl.tenant_id;
  select coalesce((payment_settings->>'gateway_live')::boolean, false) into v_live from public.tenant_settings where tenant_id = pl.tenant_id;
  if pl.simulated and not coalesce(v_demo, false) then raise exception 'Simulação só é permitida na empresa de demonstração'; end if;
  if not pl.simulated and not v_live then raise exception 'Recebimento automático não habilitado'; end if;
  select * into q from public.quotes where id = pl.quote_id for update;
  if q.payment_status <> 'approved' then raise exception 'Adesão ainda não confirmada'; end if;
  perform set_config('app.bypass', 'on', true);
  update public.payments set status = 'card_plan', method = 'cartao', notes = coalesce(notes, '') || ' — no parcelamento do cartão'
   where quote_id = q.id and kind = 'monthly' and status = 'awaiting';
  if q.installation_status = 'not_released' then
    update public.quotes set installation_status = 'to_schedule', pipeline_stage = 'instalacao' where id = q.id;
    select concat_ws(', ', c.address_street || ' ' || coalesce(c.address_number,''), c.address_district, c.address_city || '/' || c.address_state)
      into v_addr from public.customers c where c.id = q.customer_id;
    insert into public.installations(tenant_id, quote_id, customer_id, address) values (q.tenant_id, q.id, q.customer_id, v_addr) on conflict (quote_id) do nothing;
  end if;
  perform set_config('app.bypass', 'off', true);
  perform public.log_event(q.id, 'card_plan_authorized', 'Mensalidades autorizadas no cartão em ' || pl.installments || 'x de R$ ' ||
    to_char(pl.installment_cents / 100.0, 'FM999G999G990D00') || ' (limite comprometido: R$ ' || to_char(pl.total_cents / 100.0, 'FM999G999G990D00') || ')' ||
    case when pl.simulated then ' — SIMULAÇÃO' else '' end, jsonb_build_object('plan_id', pl.id, 'installments', pl.installments, 'total_cents', pl.total_cents));
end $$;
revoke all on function public.gateway_card_plan_authorized(uuid) from public, anon, authenticated;

-- Mensalidades por veículo: no cartão parcelado, as parcelas ficam como "no parcelamento" (nunca cobradas de novo).
create or replace function public.bill_vehicle(p_vehicle uuid) returns int
language plpgsql security definer set search_path = public as $$
declare v public.vehicles; q public.quotes; d date; v_due int; v_first date; amt bigint; n int; i int; tag text; m text; st text;
begin
  select * into v from public.vehicles where id = p_vehicle;
  if not found or v.quote_id is null or v.status <> 'active' then return 0; end if;
  select * into q from public.quotes where id = v.quote_id;
  if q.term_months is null or q.payment_status <> 'approved' then return 0; end if;
  if exists (select 1 from public.payments where vehicle_id = v.id and kind = 'monthly') then return 0; end if;
  m := coalesce(q.payment_method, 'pix');
  st := case when m = 'cartao' and exists (select 1 from public.card_installment_plans p where p.quote_id = q.id and p.status in ('authorized','partially_refunded')) then 'card_plan' else 'awaiting' end;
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
    insert into public.payments(tenant_id, quote_id, customer_id, vehicle_id, kind, installment, amount_cents, due_date, txid, notes, method, status)
    values (q.tenant_id, q.id, q.customer_id, v.id, 'monthly', i, amt,
            public.due_date_in((date_trunc('month', v_first) + make_interval(months => i - 2))::date, v_due),
            left(tag || 'M' || i, 25), coalesce(v.plate, v.nickname, v.category_name) || case when st = 'card_plan' then ' — no parcelamento do cartão' else '' end, m, st)
    on conflict do nothing;
  end loop;
  return q.term_months;
end $$;
revoke all on function public.bill_vehicle(uuid) from public, anon, authenticated;

-- Cancelamento de serviço: no parcelado, as parcelas futuras do veículo viram pedido de estorno parcial (o financeiro processa).
create or replace function public.staff_cancel_vehicle(p_vehicle uuid, p_reason text, p_returned boolean)
returns int language plpgsql security definer set search_path = public as $$
declare v public.vehicles; n int; k int; v_refund bigint := 0; v_monthly bigint;
begin
  select * into v from public.vehicles where id = p_vehicle for update;
  if not found then raise exception 'Veículo não encontrado'; end if;
  if not public.has_role(v.tenant_id, '{owner,commercial}') then raise exception 'permission denied' using errcode = '42501'; end if;
  if v.status = 'inactive' then raise exception 'Serviço já cancelado'; end if;
  if length(coalesce(trim(p_reason), '')) < 3 then raise exception 'Informe o motivo do cancelamento'; end if;
  perform set_config('app.bypass', 'on', true);
  -- Somente parcelas futuras em aberto são canceladas; as vencidas continuam devidas.
  update public.payments set status = 'cancelled', notes = coalesce(notes, '') || ' — cancelada com o serviço'
   where vehicle_id = v.id and kind = 'monthly' and status = 'awaiting' and due_date >= current_date;
  get diagnostics n = row_count;
  -- Parcelado no cartão: mensalidades futuras deste veículo (ou todas, se ainda não instalado) entram no estorno parcial.
  if exists (select 1 from public.card_installment_plans p where p.quote_id = v.quote_id and p.status in ('authorized','partially_refunded')) then
    select coalesce(sum(amount_cents), 0), count(*) into v_refund, k from public.payments
     where vehicle_id = v.id and kind = 'monthly' and status = 'card_plan' and due_date >= current_date;
    update public.payments set status = 'cancelled', notes = coalesce(notes, '') || ' — cancelada com o serviço (estorno no cartão)'
     where vehicle_id = v.id and kind = 'monthly' and status = 'card_plan' and due_date >= current_date;
    if k = 0 and not exists (select 1 from public.payments where vehicle_id = v.id and kind = 'monthly') then
      select coalesce(v.monthly_cents, 0) into v_monthly;
      select v_monthly * (term_months - 1) into v_refund from public.quotes where id = v.quote_id;
    end if;
    update public.card_installment_plans set refund_requested_cents = least(total_cents - refunded_cents, refund_requested_cents + v_refund)
     where quote_id = v.quote_id and status in ('authorized','partially_refunded');
    n := n + k;
  end if;
  perform set_config('app.bypass', 'off', true);
  update public.vehicles set status = 'inactive', cancelled_at = now(), cancel_reason = left(trim(p_reason), 300),
    equipment_returned_at = case when p_returned then now() else equipment_returned_at end where id = v.id;
  if p_returned then
    update public.equipment_stock set status = 'returned', updated_at = now() where tenant_id = v.tenant_id and vehicle_id = v.id;
  end if;
  if v.quote_id is not null then perform public.log_event(v.quote_id, 'vehicle_cancelled',
    'Serviço cancelado: ' || coalesce(v.plate, v.nickname, v.id::text) || ' (' || left(trim(p_reason), 120) || '); ' || n || ' mensalidade(s) futura(s) cancelada(s)' ||
    case when v_refund > 0 then '; estorno parcial no cartão a processar: R$ ' || to_char(v_refund / 100.0, 'FM999G999G990D00') else '' end || '; equipamento ' ||
    case when p_returned then 'devolvido' else 'em comodato, devolução pendente' end, jsonb_build_object('refund_requested_cents', v_refund)); end if;
  return n;
end $$;
revoke all on function public.staff_cancel_vehicle(uuid, text, boolean) from public, anon;
grant execute on function public.staff_cancel_vehicle(uuid, text, boolean) to authenticated;

-- Instalação liberada quando as mensalidades passam do cartão para boleto/PIX depois da adesão paga (somente o servidor).
create or replace function public.gateway_release_installation(p_quote uuid)
returns void language plpgsql security definer set search_path = public as $$
declare q public.quotes; v_addr text;
begin
  select * into q from public.quotes where id = p_quote for update;
  if not found or q.payment_status <> 'approved' or q.installation_status <> 'not_released' then return; end if;
  if q.payment_method = 'cartao' and not exists (select 1 from public.card_installment_plans p where p.quote_id = q.id and p.status in ('authorized','partially_refunded')) then return; end if;
  perform set_config('app.bypass', 'on', true);
  update public.quotes set installation_status = 'to_schedule', pipeline_stage = 'instalacao' where id = q.id;
  select concat_ws(', ', c.address_street || ' ' || coalesce(c.address_number,''), c.address_district, c.address_city || '/' || c.address_state)
    into v_addr from public.customers c where c.id = q.customer_id;
  insert into public.installations(tenant_id, quote_id, customer_id, address) values (q.tenant_id, q.id, q.customer_id, v_addr) on conflict (quote_id) do nothing;
  perform set_config('app.bypass', 'off', true);
end $$;
revoke all on function public.gateway_release_installation(uuid) from public, anon, authenticated;
