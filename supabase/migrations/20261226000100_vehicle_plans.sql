-- Planos individuais por veículo, cobrança individual por veículo ativado e ajustes de aprovação.
-- Somente acréscimos/ajustes de regras: nenhum dado existente é apagado.

-- 1) Seleção por veículo (quantas unidades de cada item ficam no Premium) e plano combinado.
alter table public.quotes add column if not exists plan_selection jsonb;
alter table public.quotes drop constraint if exists quotes_selected_tier_check;
alter table public.quotes add constraint quotes_selected_tier_check check (selected_tier in ('essencial','premium','mixed'));

-- 2) Mensalidade unitária de cada veículo (conforme o plano dele).
alter table public.vehicles add column if not exists monthly_cents bigint check (monthly_cents is null or monthly_cents >= 0);

-- 3) Cobranças por veículo: a mesma parcela pode existir para cada veículo do contrato.
alter table public.payments drop constraint if exists payments_quote_id_kind_installment_key;
create unique index if not exists payments_quote_kind_inst_vehicle_uniq
  on public.payments (quote_id, kind, installment, coalesce(vehicle_id, '00000000-0000-0000-0000-000000000000'::uuid));
create index if not exists payments_vehicle_idx on public.payments(vehicle_id) where vehicle_id is not null;

-- 4) Aprovação de margem aceita o plano combinado.
create or replace function public.staff_approve_margin(p_quote uuid, p_tier text)
returns void language plpgsql security definer set search_path = public as $$
declare v_tenant uuid; v_status text;
begin
  select q.tenant_id, f.snapshot->'result'->'tiers'->p_tier->'internal'->>'status' into v_tenant, v_status
  from public.quotes q left join public.quote_financials f on f.quote_id = q.id where q.id = p_quote;
  if v_tenant is null then raise exception 'Orçamento não encontrado'; end if;
  perform public.require_role(v_tenant, '{owner}');
  if p_tier not in ('essencial','premium','mixed') then raise exception 'Plano inválido'; end if;
  if coalesce(v_status, '') <> 'approval' then raise exception 'Este plano não está aguardando aprovação de margem'; end if;
  update public.quotes set margin_override = true where id = p_quote;
  perform public.log_event(p_quote, 'margin_approved', 'Margem aprovada pelo proprietário (plano ' || p_tier || ')', jsonb_build_object('tier', p_tier));
end $$;
revoke all on function public.staff_approve_margin(uuid, text) from public, anon;
grant execute on function public.staff_approve_margin(uuid, text) to authenticated;

-- 5) Aprovação de frota: confere a margem da combinação escolhida pelo cliente.
create or replace function public.staff_approve_fleet(p_quote uuid)
returns void language plpgsql security definer set search_path = public as $$
declare q public.quotes; n int; free int; st text;
begin
  select * into q from public.quotes where id = p_quote for update;
  if not found then raise exception 'Proposta não encontrada'; end if;
  perform public.require_role(q.tenant_id, '{owner,commercial}');
  select coalesce(sum(quantity), 0) into n from public.quote_items where quote_id = p_quote;
  select count(*) into free from public.equipment_stock where tenant_id = q.tenant_id and kind = 'tracker' and status = 'in_stock';
  if free < n then raise exception 'Equipamentos insuficientes em estoque: % disponíveis para % veículos', free, n; end if;
  select coalesce(f.snapshot->'result'->'tiers'->coalesce(q.selected_tier, 'mixed')->'internal'->>'status',
                  f.snapshot->'result'->'tiers'->'essencial'->'internal'->>'status') into st
  from public.quote_financials f where f.quote_id = p_quote;
  if st = 'blocked' then raise exception 'Margem abaixo do mínimo: ajuste a proposta antes de aprovar'; end if;
  perform set_config('app.bypass', 'on', true);
  update public.quotes set fleet_approved_at = now(), fleet_approved_by = auth.uid() where id = p_quote;
  perform set_config('app.bypass', 'off', true);
  perform public.log_event(p_quote, 'fleet_approved', 'Frota aprovada comercialmente (' || n || ' veículos; estoque conferido)', null);
end $$;
revoke all on function public.staff_approve_fleet(uuid) from public, anon;
grant execute on function public.staff_approve_fleet(uuid) to authenticated;

-- 6) Cobrança individual: cada veículo tem a 1ª mensalidade grátis e começa a pagar a partir da SUA ativação.
--    Condição comercial aprovada (billing_start_month) adia o início para todos os veículos.
create or replace function public.bill_vehicle(p_vehicle uuid) returns int
language plpgsql security definer set search_path = public as $$
declare v public.vehicles; q public.quotes; d date; v_due int; v_first date; amt bigint; n int; i int; tag text;
begin
  select * into v from public.vehicles where id = p_vehicle;
  if not found or v.quote_id is null or v.status <> 'active' then return 0; end if;
  select * into q from public.quotes where id = v.quote_id;
  if q.term_months is null or q.payment_status <> 'approved' then return 0; end if;
  if exists (select 1 from public.payments where vehicle_id = v.id and kind = 'monthly') then return 0; end if;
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
  insert into public.payments(tenant_id, quote_id, customer_id, vehicle_id, kind, installment, amount_cents, due_date, status, notes)
  values (q.tenant_id, q.id, q.customer_id, v.id, 'monthly', 1, 0, d, 'waived',
          'Primeira mensalidade grátis — ' || coalesce(v.plate, v.nickname, v.category_name, 'veículo'))
  on conflict do nothing;
  for i in 2..q.term_months loop
    insert into public.payments(tenant_id, quote_id, customer_id, vehicle_id, kind, installment, amount_cents, due_date, txid, notes)
    values (q.tenant_id, q.id, q.customer_id, v.id, 'monthly', i, amt,
            public.due_date_in((date_trunc('month', v_first) + make_interval(months => i - 2))::date, v_due),
            left(tag || 'M' || i, 25), coalesce(v.plate, v.nickname, v.category_name))
    on conflict do nothing;
  end loop;
  return q.term_months;
end $$;
revoke all on function public.bill_vehicle(uuid) from public, anon, authenticated;

-- 7) Instalação por veículo: registra o equipamento, ativa e gera as cobranças daquele veículo.
create or replace function public.staff_install_vehicle(p_vehicle uuid, p_data jsonb)
returns void language plpgsql security definer set search_path = public as $$
declare v public.vehicles; inst public.installations; q public.quotes; v_imei text := nullif(trim(p_data->>'imei'), '');
begin
  select * into v from public.vehicles where id = p_vehicle for update;
  if not found then raise exception 'Veículo não encontrado'; end if;
  select * into inst from public.installations where quote_id = v.quote_id;
  if not (public.has_role(v.tenant_id, '{owner,commercial}') or (inst.installer_user_id = auth.uid() and public.has_role(v.tenant_id, '{installer}'))) then
    raise exception 'permission denied' using errcode = '42501';
  end if;
  select * into q from public.quotes where id = v.quote_id;
  if q.id is not null and q.payment_status <> 'approved' then raise exception 'Pagamento da adesão não aprovado'; end if;
  if v_imei is null then raise exception 'Informe o IMEI/identificação do equipamento'; end if;
  if v.plate is null and v.plate_missing_reason is null and v.chassis is null then raise exception 'Veículo sem placa/chassi cadastrado'; end if;
  update public.vehicles set equipment_imei = v_imei, chip_iccid = nullif(p_data->>'iccid',''), chip_line = nullif(p_data->>'line',''),
    chip_operator = coalesce(nullif(p_data->>'operator',''), chip_operator), chip_company = coalesce(nullif(p_data->>'company',''), chip_company),
    tracker_model = coalesce(nullif(p_data->>'tracker_model',''), tracker_model),
    odometer_start = coalesce(nullif(p_data->>'odometer_start','')::int, odometer_start), status = 'active', installed_at = coalesce(installed_at, now())
  where id = p_vehicle;
  update public.equipment_stock set status = 'installed', vehicle_id = p_vehicle
    where tenant_id = v.tenant_id and ((kind = 'tracker' and identifier = v_imei) or (kind = 'chip' and identifier = nullif(p_data->>'iccid','')));
  perform public.bill_vehicle(p_vehicle);
  if v.quote_id is not null then perform public.log_event(v.quote_id, 'vehicle_installed', 'Veículo instalado e cobrança individual gerada: ' || coalesce(v.plate, v.nickname, v.id::text), null); end if;
end $$;
revoke all on function public.staff_install_vehicle(uuid, jsonb) from public, anon;
grant execute on function public.staff_install_vehicle(uuid, jsonb) to authenticated;

-- 8) Conclusão: todos os veículos ativos; cada um já tem sua própria cobrança.
create or replace function public.staff_complete_installation(p_quote uuid, p_vehicles jsonb, p_notes text)
returns void language plpgsql security definer set search_path = public as $$
declare v public.installations; q public.quotes; el jsonb; r record;
begin
  select * into v from public.installations where quote_id = p_quote for update;
  if not found then raise exception 'Instalação não encontrada'; end if;
  if not (public.has_role(v.tenant_id, '{owner,commercial}') or (v.installer_user_id = auth.uid() and public.has_role(v.tenant_id, '{installer}'))) then
    raise exception 'permission denied' using errcode = '42501';
  end if;
  if v.status = 'done' then raise exception 'Instalação já concluída'; end if;
  select * into q from public.quotes where id = p_quote;
  if q.payment_status <> 'approved' then raise exception 'Pagamento da adesão não aprovado'; end if;
  for el in select * from jsonb_array_elements(coalesce(p_vehicles, '[]'::jsonb)) loop
    if coalesce(trim(el->>'imei'), '') = '' then raise exception 'Informe o IMEI/identificação do equipamento de todos os veículos'; end if;
    perform public.staff_install_vehicle((el->>'id')::uuid, el);
  end loop;
  if exists (select 1 from public.vehicles where quote_id = p_quote and status not in ('active','inactive')) then
    raise exception 'Todos os veículos do contrato precisam de equipamento registrado';
  end if;
  for r in select id from public.vehicles where quote_id = p_quote and status = 'active' loop perform public.bill_vehicle(r.id); end loop;
  update public.installations set status = 'done', completed_at = now(), completed_by = auth.uid(), notes = coalesce(p_notes, notes) where id = v.id;
  update public.customers set status = 'active' where id = q.customer_id;
  perform set_config('app.bypass', 'on', true);
  update public.quotes set installation_status = 'done', client_status = 'active', pipeline_stage = 'ativo' where id = p_quote;
  perform set_config('app.bypass', 'off', true);
  perform public.log_event(p_quote, 'installation_done', 'Instalação concluída e cliente ativado', null);
end $$;
revoke all on function public.staff_complete_installation(uuid, jsonb, text) from public, anon;
grant execute on function public.staff_complete_installation(uuid, jsonb, text) to authenticated;

-- 9) Seleção de planos e mensalidade por veículo só mudam pelo fluxo oficial (servidor/RPC), nunca direto pela equipe.
create or replace function public.protect_quote() returns trigger language plpgsql as $$
begin
  if auth.uid() is not null and coalesce(current_setting('app.bypass', true), '') <> 'on' then
    if new.pricing is distinct from old.pricing or new.channel is distinct from old.channel
      or new.term_months is distinct from old.term_months or new.selected_tier is distinct from old.selected_tier
      or new.plan_selection is distinct from old.plan_selection
      or new.adhesion_total_cents is distinct from old.adhesion_total_cents or new.monthly_total_cents is distinct from old.monthly_total_cents
      or new.contract_total_cents is distinct from old.contract_total_cents or new.token_hash is distinct from old.token_hash
      or new.tenant_id is distinct from old.tenant_id or new.code is distinct from old.code
      or new.partner_status is distinct from old.partner_status or new.contract_status is distinct from old.contract_status
      or new.payment_status is distinct from old.payment_status or new.installation_status is distinct from old.installation_status
      or new.consent_at is distinct from old.consent_at or new.contract_data is distinct from old.contract_data then
      raise exception 'Condições e status do orçamento só podem ser alterados pelo fluxo oficial' using errcode = '42501';
    end if;
  end if;
  return new;
end $$;
create or replace function public.protect_vehicle_price() returns trigger language plpgsql as $$
begin
  if auth.uid() is not null and coalesce(current_setting('app.bypass', true), '') <> 'on'
     and (new.monthly_cents is distinct from old.monthly_cents or new.tier is distinct from old.tier) then
    raise exception 'Plano e mensalidade do veículo só mudam pelo fluxo oficial' using errcode = '42501';
  end if;
  return new;
end $$;
drop trigger if exists trg_protect_vehicle_price on public.vehicles;
create trigger trg_protect_vehicle_price before update on public.vehicles for each row execute function public.protect_vehicle_price();
