-- RLS e RPCs de fluxo da equipe. Visitantes anônimos NÃO acessam tabelas:
-- toda operação pública passa pelo backend (Netlify Function) com validação e rate limit.

do $$ declare t text; begin
  foreach t in array array['tenants','tenant_domains','platform_admins','tenant_members','tenant_settings','vehicle_categories','vehicle_brands',
    'vehicle_models','price_rules','tenant_costs','category_costs','discount_rules','campaigns','benefits','faqs','partners','partner_offers',
    'referral_links','visits','customers','quotes','quote_items','quote_financials','quote_events','partner_validations','contract_templates',
    'contracts','vehicles','payments','payment_proofs','installations','notifications','audit_log','rate_limits'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('alter table public.%I force row level security', t);
    execute format('revoke all on public.%I from anon', t);
  end loop;
end $$;

-- Remove políticas anteriores destas tabelas (idempotente) antes de recriar
do $$ declare r record; begin
  for r in select policyname, tablename from pg_policies where schemaname = 'public' and policyname like 'ro_%' loop
    execute format('drop policy %I on public.%I', r.policyname, r.tablename);
  end loop;
end $$;

-- Tenants / membros
create policy ro_tenants_sel on public.tenants for select to authenticated using (public.has_role(id));
create policy ro_tenants_all on public.tenants for all to authenticated using (public.is_platform_admin()) with check (public.is_platform_admin());
create policy ro_domains_sel on public.tenant_domains for select to authenticated using (public.has_role(tenant_id));
create policy ro_domains_all on public.tenant_domains for all to authenticated using (public.is_platform_admin()) with check (public.is_platform_admin());
create policy ro_padmin_sel on public.platform_admins for select to authenticated using (user_id = auth.uid() or public.is_platform_admin());
create policy ro_members_sel on public.tenant_members for select to authenticated using (public.has_role(tenant_id));
create policy ro_members_ins on public.tenant_members for insert to authenticated with check (public.has_role(tenant_id, '{owner}'));
create policy ro_members_upd on public.tenant_members for update to authenticated
  using (public.has_role(tenant_id, '{owner}') and (user_id <> auth.uid() or public.is_platform_admin()))
  with check (public.has_role(tenant_id, '{owner}'));
create policy ro_members_del on public.tenant_members for delete to authenticated
  using (public.has_role(tenant_id, '{owner}') and user_id <> auth.uid());

-- Configuração/catálogo: leitura para membros; escrita conforme perfil
create policy ro_settings_sel on public.tenant_settings for select to authenticated using (public.has_role(tenant_id));
create policy ro_settings_upd on public.tenant_settings for update to authenticated using (public.has_role(tenant_id, '{owner}')) with check (public.has_role(tenant_id, '{owner}'));
create policy ro_settings_ins on public.tenant_settings for insert to authenticated with check (public.is_platform_admin());

do $$ declare t text; begin
  -- catálogo e conteúdo comercial: proprietário e comercial editam
  foreach t in array array['vehicle_categories','vehicle_brands','vehicle_models','benefits','faqs','campaigns','referral_links'] loop
    execute format('create policy ro_%s_sel on public.%I for select to authenticated using (public.has_role(tenant_id))', t, t);
    execute format('create policy ro_%s_ins on public.%I for insert to authenticated with check (public.has_role(tenant_id, ''{owner,commercial}''))', t, t);
    execute format('create policy ro_%s_upd on public.%I for update to authenticated using (public.has_role(tenant_id, ''{owner,commercial}'')) with check (public.has_role(tenant_id, ''{owner,commercial}''))', t, t);
    execute format('create policy ro_%s_del on public.%I for delete to authenticated using (public.has_role(tenant_id, ''{owner}''))', t, t);
  end loop;
  -- regras comerciais sensíveis: somente proprietário edita
  foreach t in array array['price_rules','discount_rules','partners','contract_templates'] loop
    execute format('create policy ro_%s_sel on public.%I for select to authenticated using (public.has_role(tenant_id, ''{owner,commercial,financial}''))', t, t);
    execute format('create policy ro_%s_ins on public.%I for insert to authenticated with check (public.has_role(tenant_id, ''{owner}''))', t, t);
    execute format('create policy ro_%s_upd on public.%I for update to authenticated using (public.has_role(tenant_id, ''{owner}'')) with check (public.has_role(tenant_id, ''{owner}''))', t, t);
    execute format('create policy ro_%s_del on public.%I for delete to authenticated using (public.has_role(tenant_id, ''{owner}''))', t, t);
  end loop;
  -- custos internos e preços de parceiros: proprietário e financeiro
  foreach t in array array['tenant_costs','category_costs','partner_offers'] loop
    execute format('create policy ro_%s_sel on public.%I for select to authenticated using (public.has_role(tenant_id, ''{owner,financial}''))', t, t);
    execute format('create policy ro_%s_ins on public.%I for insert to authenticated with check (public.has_role(tenant_id, ''{owner}''))', t, t);
    execute format('create policy ro_%s_upd on public.%I for update to authenticated using (public.has_role(tenant_id, ''{owner}'')) with check (public.has_role(tenant_id, ''{owner}''))', t, t);
    execute format('create policy ro_%s_del on public.%I for delete to authenticated using (public.has_role(tenant_id, ''{owner}''))', t, t);
  end loop;
end $$;

create policy ro_qfin_sel on public.quote_financials for select to authenticated using (public.has_role(tenant_id, '{owner,financial}'));
create policy ro_visits_sel on public.visits for select to authenticated using (public.has_role(tenant_id, '{owner,commercial}'));
create policy ro_audit_sel on public.audit_log for select to authenticated using (public.has_role(tenant_id, '{owner}'));

-- Comercial
create policy ro_customers_sel on public.customers for select to authenticated using (public.has_role(tenant_id, '{owner,commercial,financial}'));
create policy ro_customers_ins on public.customers for insert to authenticated with check (public.has_role(tenant_id, '{owner,commercial}'));
create policy ro_customers_upd on public.customers for update to authenticated using (public.has_role(tenant_id, '{owner,commercial}')) with check (public.has_role(tenant_id, '{owner,commercial}'));

create policy ro_quotes_sel on public.quotes for select to authenticated using (public.has_role(tenant_id, '{owner,commercial,financial}'));
create policy ro_quotes_upd on public.quotes for update to authenticated using (public.has_role(tenant_id, '{owner,commercial}')) with check (public.has_role(tenant_id, '{owner,commercial}'));
create policy ro_qitems_sel on public.quote_items for select to authenticated using (public.has_role(tenant_id, '{owner,commercial,financial}'));
create policy ro_qevents_sel on public.quote_events for select to authenticated using (public.has_role(tenant_id, '{owner,commercial,financial}'));
create policy ro_pval_sel on public.partner_validations for select to authenticated using (public.has_role(tenant_id, '{owner,commercial}'));
create policy ro_contracts_sel on public.contracts for select to authenticated using (public.has_role(tenant_id, '{owner,commercial,financial}'));
create policy ro_payments_sel on public.payments for select to authenticated using (public.has_role(tenant_id, '{owner,commercial,financial}'));
create policy ro_proofs_sel on public.payment_proofs for select to authenticated using (public.has_role(tenant_id, '{owner,financial}'));

-- Instalações/veículos: instalador vê somente o que foi atribuído a ele
create policy ro_inst_sel on public.installations for select to authenticated using (
  public.has_role(tenant_id, '{owner,commercial,financial}') or (installer_user_id = auth.uid() and public.has_role(tenant_id, '{installer}')));
create policy ro_vehicles_sel on public.vehicles for select to authenticated using (
  public.has_role(tenant_id, '{owner,commercial,financial}') or (public.has_role(tenant_id, '{installer}') and exists (
    select 1 from public.installations i where i.quote_id = vehicles.quote_id and i.installer_user_id = auth.uid())));
create policy ro_vehicles_upd on public.vehicles for update to authenticated using (public.has_role(tenant_id, '{owner,commercial}')) with check (public.has_role(tenant_id, '{owner,commercial}'));

create policy ro_notif_sel on public.notifications for select to authenticated using (
  public.has_role(tenant_id) and (user_id is null or user_id = auth.uid()));

grant select, insert, update, delete on all tables in schema public to authenticated;
grant usage, select on all sequences in schema public to authenticated;
revoke all on public.rate_limits from authenticated;

-- ============================================================
-- RPCs DE FLUXO (validam perfil e máquina de estados)
-- ============================================================
create or replace function public.staff_decide_partner_validation(p_id uuid, p_approve boolean, p_notes text)
returns void language plpgsql security definer set search_path = public as $$
declare v public.partner_validations; v_q public.quotes;
begin
  select * into v from public.partner_validations where id = p_id for update;
  if not found then raise exception 'Validação não encontrada'; end if;
  perform public.require_role(v.tenant_id, '{owner,commercial}');
  if v.status <> 'pending' then raise exception 'Validação já decidida'; end if;
  update public.partner_validations set status = case when p_approve then 'approved' else 'rejected' end,
    decided_by = auth.uid(), decided_at = now(), decision_notes = p_notes where id = p_id;
  perform set_config('app.bypass', 'on', true);
  update public.quotes set partner_status = case when p_approve then 'approved' else 'rejected' end,
    contract_status = case when p_approve then 'data_pending' else contract_status end,
    pipeline_stage = 'contratacao'
  where id = v.quote_id returning * into v_q;
  perform set_config('app.bypass', 'off', true);
  perform public.log_event(v.quote_id, case when p_approve then 'partner_approved' else 'partner_rejected' end,
    case when p_approve then 'Vínculo com parceiro confirmado' else 'Vínculo com parceiro não confirmado' end, jsonb_build_object('notes', p_notes));
end $$;

create or replace function public.staff_review_payment(p_payment uuid, p_decision text, p_bank_confirmed boolean, p_notes text)
returns void language plpgsql security definer set search_path = public as $$
declare v public.payments; v_inst_addr text;
begin
  select * into v from public.payments where id = p_payment for update;
  if not found then raise exception 'Pagamento não encontrado'; end if;
  perform public.require_role(v.tenant_id, '{owner,financial}');
  if p_decision not in ('in_review','approved','rejected') then raise exception 'Decisão inválida'; end if;
  if v.status in ('approved','waived','cancelled') then raise exception 'Pagamento já finalizado'; end if;
  if p_decision = 'approved' and not coalesce(p_bank_confirmed, false) then
    raise exception 'Confirme a entrada do valor na conta bancária antes de aprovar';
  end if;
  if p_decision = 'rejected' and coalesce(trim(p_notes), '') = '' then raise exception 'Informe o motivo da rejeição'; end if;

  update public.payments set status = p_decision,
    bank_confirmed_at = case when p_decision = 'approved' then now() else bank_confirmed_at end,
    approved_by = case when p_decision = 'approved' then auth.uid() else approved_by end,
    approved_at = case when p_decision = 'approved' then now() else approved_at end,
    rejection_reason = case when p_decision = 'rejected' then p_notes else null end,
    notes = coalesce(p_notes, notes)
  where id = p_payment;

  update public.payment_proofs set status = case p_decision when 'approved' then 'approved' when 'rejected' then 'rejected' else status end,
    review_notes = p_notes, reviewed_by = auth.uid(), reviewed_at = now()
  where payment_id = p_payment and status = 'received';

  if v.kind = 'adhesion' then
    perform set_config('app.bypass', 'on', true);
    update public.quotes set payment_status = p_decision,
      installation_status = case when p_decision = 'approved' then 'to_schedule' else installation_status end,
      pipeline_stage = case when p_decision = 'approved' then 'instalacao' else pipeline_stage end,
      quote_status = case when p_decision = 'approved' then 'won' else quote_status end
    where id = v.quote_id;
    perform set_config('app.bypass', 'off', true);
    if p_decision = 'approved' then
      select concat_ws(', ', c.address_street || ' ' || coalesce(c.address_number,''), c.address_district, c.address_city || '/' || c.address_state)
        into v_inst_addr from public.customers c where c.id = v.customer_id;
      insert into public.installations(tenant_id, quote_id, customer_id, address)
      values (v.tenant_id, v.quote_id, v.customer_id, v_inst_addr) on conflict (quote_id) do nothing;
    end if;
  end if;
  perform public.log_event(v.quote_id, 'payment_' || p_decision,
    case p_decision when 'approved' then 'Pagamento confirmado na conta bancária' when 'rejected' then 'Comprovante rejeitado' else 'Pagamento em conferência' end,
    jsonb_build_object('payment_id', p_payment, 'kind', v.kind, 'installment', v.installment, 'notes', p_notes));
end $$;

create or replace function public.staff_schedule_installation(p_quote uuid, p_date date, p_time text, p_installer uuid, p_address text, p_notes text)
returns void language plpgsql security definer set search_path = public as $$
declare v public.installations;
begin
  select * into v from public.installations where quote_id = p_quote for update;
  if not found then raise exception 'Instalação não liberada: pagamento da adesão ainda não aprovado'; end if;
  perform public.require_role(v.tenant_id, '{owner,commercial}');
  if v.status = 'done' then raise exception 'Instalação já concluída'; end if;
  if p_installer is not null and not exists (select 1 from public.tenant_members where tenant_id = v.tenant_id and user_id = p_installer and active) then
    raise exception 'Instalador inválido';
  end if;
  update public.installations set status = 'scheduled', scheduled_date = p_date, scheduled_time = p_time,
    installer_user_id = p_installer, address = coalesce(p_address, address), notes = p_notes where id = v.id;
  perform set_config('app.bypass', 'on', true);
  update public.quotes set installation_status = 'scheduled' where id = p_quote;
  perform set_config('app.bypass', 'off', true);
  perform public.log_event(p_quote, 'installation_scheduled', 'Instalação agendada', jsonb_build_object('date', p_date, 'time', p_time));
end $$;

-- p_vehicles: [{"id": uuid, "imei": "...", "iccid": "...", "line": "..."}]
create or replace function public.staff_complete_installation(p_quote uuid, p_vehicles jsonb, p_notes text)
returns void language plpgsql security definer set search_path = public as $$
declare v public.installations; q public.quotes; el jsonb; i int; v_monthly bigint; v_day date := current_date;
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
    update public.vehicles set equipment_imei = el->>'imei', chip_iccid = el->>'iccid', chip_line = el->>'line',
      status = 'active', installed_at = now()
    where id = (el->>'id')::uuid and quote_id = p_quote;
  end loop;
  if exists (select 1 from public.vehicles where quote_id = p_quote and status <> 'active') then
    raise exception 'Todos os veículos do contrato precisam de equipamento registrado';
  end if;

  update public.installations set status = 'done', completed_at = now(), completed_by = auth.uid(),
    notes = coalesce(p_notes, notes) where id = v.id;
  update public.customers set status = 'active' where id = q.customer_id;
  perform set_config('app.bypass', 'on', true);
  update public.quotes set installation_status = 'done', client_status = 'active', pipeline_stage = 'ativo' where id = p_quote;
  perform set_config('app.bypass', 'off', true);

  -- Vencimentos: 1ª mensalidade grátis (rastreamento); demais mensais a partir da instalação
  v_monthly := coalesce(q.monthly_total_cents, 0);
  insert into public.payments(tenant_id, quote_id, customer_id, kind, installment, amount_cents, due_date, status, notes)
  values (q.tenant_id, q.id, q.customer_id, 'monthly', 1, 0, v_day, 'waived', 'Primeira mensalidade grátis (campanha)')
  on conflict do nothing;
  for i in 2..q.term_months loop
    insert into public.payments(tenant_id, quote_id, customer_id, kind, installment, amount_cents, due_date, txid)
    values (q.tenant_id, q.id, q.customer_id, 'monthly', i, v_monthly, (v_day + make_interval(months => i - 1))::date,
            left(regexp_replace(q.code, '[^A-Za-z0-9]', '', 'g') || 'M' || i, 25))
    on conflict do nothing;
  end loop;
  perform public.log_event(p_quote, 'installation_done', 'Instalação concluída e cliente ativado', null);
end $$;

create or replace function public.staff_set_stage(p_quote uuid, p_stage text, p_lost_reason text)
returns void language plpgsql security definer set search_path = public as $$
declare v_tenant uuid;
begin
  select tenant_id into v_tenant from public.quotes where id = p_quote;
  if v_tenant is null then raise exception 'Orçamento não encontrado'; end if;
  perform public.require_role(v_tenant, '{owner,commercial}');
  update public.quotes set pipeline_stage = p_stage,
    quote_status = case when p_stage = 'perdido' then 'lost' when quote_status = 'lost' then 'negotiating' else quote_status end,
    lost_reason = case when p_stage = 'perdido' then p_lost_reason else null end
  where id = p_quote;
  perform public.log_event(p_quote, 'stage_changed', 'Etapa alterada para ' || p_stage, jsonb_build_object('lost_reason', p_lost_reason));
end $$;

create or replace function public.staff_add_note(p_quote uuid, p_message text)
returns void language plpgsql security definer set search_path = public as $$
declare v_tenant uuid;
begin
  select tenant_id into v_tenant from public.quotes where id = p_quote;
  perform public.require_role(v_tenant, '{owner,commercial,financial}');
  if coalesce(trim(p_message), '') = '' then raise exception 'Anotação vazia'; end if;
  insert into public.quote_events(tenant_id, quote_id, type, message, actor, actor_user_id)
  values (v_tenant, p_quote, 'note', left(p_message, 4000), 'staff', auth.uid());
end $$;

create or replace function public.staff_approve_template(p_template uuid)
returns void language plpgsql security definer set search_path = public as $$
declare v public.contract_templates;
begin
  select * into v from public.contract_templates where id = p_template for update;
  if not found then raise exception 'Modelo não encontrado'; end if;
  perform public.require_role(v.tenant_id, '{owner}');
  if v.body ~* '\[PENDENTE' then
    raise exception 'O modelo ainda contém trechos marcados como [PENDENTE]. Insira as cláusulas do contrato oficial antes de aprovar.';
  end if;
  update public.contract_templates set status = 'archived' where tenant_id = v.tenant_id and status = 'approved' and id <> v.id;
  update public.contract_templates set status = 'approved', approved_by = auth.uid(), approved_at = now() where id = v.id;
end $$;

create or replace function public.mark_notifications_read(p_tenant uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  perform public.require_role(p_tenant, null);
  update public.notifications set read_by = array_append(read_by, auth.uid())
  where tenant_id = p_tenant and not (auth.uid() = any(read_by)) and (user_id is null or user_id = auth.uid());
end $$;

-- LGPD: anonimiza dados pessoais preservando registros financeiros/contratuais obrigatórios
create or replace function public.staff_anonymize_customer(p_customer uuid)
returns void language plpgsql security definer set search_path = public as $$
declare v public.customers;
begin
  select * into v from public.customers where id = p_customer for update;
  if not found then raise exception 'Cliente não encontrado'; end if;
  perform public.require_role(v.tenant_id, '{owner}');
  if exists (select 1 from public.vehicles where customer_id = p_customer and status = 'active') then
    raise exception 'Cliente possui contrato ativo. Encerre o contrato antes de anonimizar.';
  end if;
  update public.customers set name = 'Titular anonimizado', trade_name = null, email = null, phone = null,
    responsible_name = null, responsible_document = null, address_zip = null, address_street = null, address_number = null,
    address_complement = null, address_district = null, notes = null, status = 'inactive', anonymized_at = now()
  where id = p_customer;
  perform set_config('app.bypass', 'on', true);
  update public.quotes set contact_name = 'Titular anonimizado', whatsapp = '00000000000', email = null, company_name = null,
    trade_name = null, responsible_name = null, ip_hash = null, user_agent = null, contract_data = null
  where customer_id = p_customer and contract_status <> 'accepted';
  perform set_config('app.bypass', 'off', true);
end $$;

-- Exclusão de leads não contratados (LGPD)
create or replace function public.staff_delete_lead(p_quote uuid)
returns void language plpgsql security definer set search_path = public as $$
declare q public.quotes;
begin
  select * into q from public.quotes where id = p_quote;
  if not found then raise exception 'Orçamento não encontrado'; end if;
  perform public.require_role(q.tenant_id, '{owner}');
  if q.contract_status = 'accepted' or exists (select 1 from public.payments where quote_id = p_quote) then
    raise exception 'Orçamento com contrato/pagamento não pode ser excluído (obrigação legal). Use a anonimização.';
  end if;
  delete from public.partner_validations where quote_id = p_quote;
  delete from public.contracts where quote_id = p_quote;
  delete from public.vehicles where quote_id = p_quote;
  delete from public.quotes where id = p_quote;
end $$;

do $$ declare f text; begin
  foreach f in array array['staff_decide_partner_validation(uuid,boolean,text)','staff_review_payment(uuid,text,boolean,text)',
    'staff_schedule_installation(uuid,date,text,uuid,text,text)','staff_complete_installation(uuid,jsonb,text)','staff_set_stage(uuid,text,text)',
    'staff_add_note(uuid,text)','staff_approve_template(uuid)','mark_notifications_read(uuid)','staff_anonymize_customer(uuid)','staff_delete_lead(uuid)'] loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;
