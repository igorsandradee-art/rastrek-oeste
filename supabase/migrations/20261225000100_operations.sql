-- RASTREK OESTE 3.0 — Operação: cadastro completo, vencimentos, veículos (ficha), instalações parciais,
-- estoque, tickets, fila de e-mails e aprovação de frotas grandes. Nada é apagado; dados reais preservados.

-- 1) Cliente: campos de cadastro (somente os necessários; gênero opcional).
alter table public.customers add column if not exists birth_date date;
alter table public.customers add column if not exists gender text check (gender is null or gender in ('feminino','masculino','outro','nao_informar'));
alter table public.customers add column if not exists country text not null default 'BR';
alter table public.customers add column if not exists landline text;

-- 2) Configurações: vencimentos permitidos, frota grande e e-mail.
alter table public.tenant_settings add column if not exists due_days int[] not null default '{1,5,10,15,20,25,30}';
alter table public.tenant_settings add column if not exists large_fleet_threshold int not null default 10 check (large_fleet_threshold >= 2);
alter table public.tenant_settings add column if not exists email_from text;

-- 3) Proposta: aprovação comercial de frota grande e mês/ano inicial de cobrança.
alter table public.quotes add column if not exists fleet_approved_at timestamptz;
alter table public.quotes add column if not exists fleet_approved_by uuid;
alter table public.quotes add column if not exists billing_start_month date;

-- 4) Veículo: ficha individual (cliente) + dados técnicos (admin/instalador) + alertas.
alter table public.vehicles drop constraint if exists vehicles_status_check;
alter table public.vehicles add constraint vehicles_status_check check (status in ('pending_data','pending_install','active','inactive'));
alter table public.vehicles add column if not exists nickname text;
alter table public.vehicles add column if not exists engine text;
alter table public.vehicles add column if not exists plate_missing_reason text;
alter table public.vehicles add column if not exists branch text;
alter table public.vehicles add column if not exists doc_paths jsonb not null default '{}';
alter table public.vehicles add column if not exists data_submitted_at timestamptz;
alter table public.vehicles add column if not exists tracker_model text;
alter table public.vehicles add column if not exists chip_company text;
alter table public.vehicles add column if not exists chip_operator text;
alter table public.vehicles add column if not exists odometer_start int check (odometer_start is null or odometer_start >= 0);
alter table public.vehicles add column if not exists odometer_exit int check (odometer_exit is null or odometer_exit >= 0);
alter table public.vehicles add column if not exists fipe_code text;
alter table public.vehicles add column if not exists fipe_value_cents bigint check (fipe_value_cents is null or fipe_value_cents >= 0);
alter table public.vehicles add column if not exists timezone text not null default 'America/Bahia';
alter table public.vehicles add column if not exists expected_kmpl numeric(6,2) check (expected_kmpl is null or expected_kmpl > 0);
alter table public.vehicles add column if not exists tolerance_pct int check (tolerance_pct is null or tolerance_pct between 0 and 100);
alter table public.vehicles add column if not exists alerts jsonb not null default
  '{"panico":true,"movimento":false,"velocidade":false,"velocidade_kmh":110,"ignicao":false,"bateria":true,"desconexao":true,"cerca":false,"push":true,"som":true}';
alter table public.vehicles add column if not exists tech_notes text;
alter table public.vehicles add column if not exists updated_at timestamptz not null default now();
-- Placa e chassi não se repetem entre veículos ativos/pendentes da mesma empresa.
create unique index if not exists vehicles_plate_uniq on public.vehicles(tenant_id, plate) where plate is not null and status <> 'inactive';
create unique index if not exists vehicles_chassis_uniq on public.vehicles(tenant_id, upper(chassis)) where chassis is not null and status <> 'inactive';
create unique index if not exists vehicles_imei_uniq on public.vehicles(tenant_id, equipment_imei) where equipment_imei is not null and status <> 'inactive';
create index if not exists vehicles_customer_idx on public.vehicles(tenant_id, customer_id);
drop trigger if exists trg_touch on public.vehicles;
create trigger trg_touch before update on public.vehicles for each row execute function public.touch_updated_at();
-- Instalador também registra dados técnicos dos veículos das suas instalações.
drop policy if exists ro_vehicles_upd_installer on public.vehicles;
create policy ro_vehicles_upd_installer on public.vehicles for update to authenticated using (
  public.has_role(tenant_id, '{installer}') and exists (select 1 from public.installations i where i.quote_id = vehicles.quote_id and i.installer_user_id = auth.uid()))
  with check (public.has_role(tenant_id, '{installer}'));
drop policy if exists ro_vehicles_ins on public.vehicles;
create policy ro_vehicles_ins on public.vehicles for insert to authenticated with check (public.has_role(tenant_id, '{owner,commercial}'));

-- 5) Instalação: responsável, checklist e fotos.
alter table public.installations add column if not exists responsible text;
alter table public.installations add column if not exists checklist jsonb not null default '{}';
alter table public.installations add column if not exists photo_paths jsonb not null default '[]';

-- 6) Cobrança: método, contestação, envio e cobrança por veículo.
alter table public.payments add column if not exists method text not null default 'pix' check (method in ('pix','boleto','cartao','dinheiro','transferencia','outro'));
alter table public.payments add column if not exists disputed boolean not null default false;
alter table public.payments add column if not exists dispute_reason text;
alter table public.payments add column if not exists sent_at timestamptz;
alter table public.payments add column if not exists vehicle_id uuid references public.vehicles(id) on delete set null;
grant update (method, disputed, dispute_reason, sent_at, notes, due_date) on public.payments to authenticated;
drop policy if exists ro_payments_upd_fin on public.payments;
create policy ro_payments_upd_fin on public.payments for update to authenticated using (public.has_role(tenant_id, '{owner,financial}')) with check (public.has_role(tenant_id, '{owner,financial}'));
-- Campos de aprovação só mudam pela função de conferência (evita aprovação sem confirmação bancária).
create or replace function public.protect_payment() returns trigger language plpgsql as $$
begin
  -- Somente edições diretas do painel (papel authenticated) são restritas; funções de conferência e o backend seguem as regras próprias.
  if current_user <> 'authenticated' or current_setting('app.bypass', true) = 'on' then return new; end if;
  if new.status is distinct from old.status or new.amount_cents is distinct from old.amount_cents or new.bank_confirmed_at is distinct from old.bank_confirmed_at
     or new.approved_by is distinct from old.approved_by or new.approved_at is distinct from old.approved_at or new.quote_id is distinct from old.quote_id
     or new.kind is distinct from old.kind or new.installment is distinct from old.installment then
    raise exception 'Use a conferência de pagamento para alterar valor ou situação' using errcode = '42501';
  end if;
  return new;
end $$;
drop trigger if exists trg_protect_payment on public.payments;
create trigger trg_protect_payment before update on public.payments for each row execute function public.protect_payment();

-- 7) Estoque de equipamentos e chips.
create table if not exists public.equipment_stock (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  kind text not null check (kind in ('tracker','chip')),
  identifier text not null check (length(identifier) between 4 and 40),
  model text, operator text, company text,
  status text not null default 'in_stock' check (status in ('in_stock','allocated','installed','defective','returned')),
  vehicle_id uuid references public.vehicles(id) on delete set null,
  notes text,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  unique (tenant_id, kind, identifier)
);
create index if not exists equipment_stock_status_idx on public.equipment_stock(tenant_id, kind, status);

-- 8) Tickets (protocolos) e histórico.
create table if not exists public.tickets (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  protocol text not null,
  customer_id uuid references public.customers(id) on delete set null,
  vehicle_id uuid references public.vehicles(id) on delete set null,
  quote_id uuid references public.quotes(id) on delete set null,
  category text not null default 'suporte' check (category in ('suporte','financeiro','instalacao','manutencao','comercial','cancelamento','outro')),
  priority text not null default 'normal' check (priority in ('baixa','normal','alta','urgente')),
  status text not null default 'aberto' check (status in ('aberto','em_andamento','aguardando_cliente','resolvido','fechado')),
  title text not null check (length(title) between 3 and 160),
  description text,
  assignee_user_id uuid,
  due_at timestamptz,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  unique (tenant_id, protocol)
);
create table if not exists public.ticket_events (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  ticket_id uuid not null references public.tickets(id) on delete cascade,
  message text not null check (length(message) between 1 and 4000),
  attachment_path text,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now()
);
create index if not exists ticket_events_ticket_idx on public.ticket_events(ticket_id, created_at);
create or replace function public.ticket_protocol() returns trigger language plpgsql as $$
declare n int;
begin
  if new.protocol is null or new.protocol = '' then
    perform pg_advisory_xact_lock(hashtext('ticket:' || new.tenant_id::text));
    select count(*) + 1 into n from public.tickets where tenant_id = new.tenant_id and protocol like 'TK' || to_char(now(), 'YYMM') || '%';
    new.protocol := 'TK' || to_char(now(), 'YYMM') || lpad(n::text, 4, '0');
  end if;
  return new;
end $$;
drop trigger if exists trg_ticket_protocol on public.tickets;
create trigger trg_ticket_protocol before insert on public.tickets for each row execute function public.ticket_protocol();
create or replace function public.ticket_log_change() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.status is distinct from old.status or new.assignee_user_id is distinct from old.assignee_user_id or new.priority is distinct from old.priority then
    insert into public.ticket_events(tenant_id, ticket_id, message, created_by)
    values (new.tenant_id, new.id, concat_ws(' · ',
      case when new.status is distinct from old.status then 'Status: ' || old.status || ' → ' || new.status end,
      case when new.priority is distinct from old.priority then 'Prioridade: ' || old.priority || ' → ' || new.priority end,
      case when new.assignee_user_id is distinct from old.assignee_user_id then 'Responsável alterado' end), auth.uid());
  end if;
  return new;
end $$;
drop trigger if exists trg_ticket_log on public.tickets;
create trigger trg_ticket_log after update on public.tickets for each row execute function public.ticket_log_change();

-- 9) Fila de e-mails (envio somente quando houver provedor configurado; falhas registradas e reenvio).
create table if not exists public.email_outbox (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  quote_id uuid references public.quotes(id) on delete set null,
  to_email text not null check (to_email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  subject text not null, body text not null,
  status text not null default 'queued' check (status in ('queued','sent','failed','not_configured','cancelled')),
  attempts int not null default 0, last_error text,
  created_at timestamptz not null default now(), sent_at timestamptz
);
create index if not exists email_outbox_status_idx on public.email_outbox(tenant_id, status, created_at desc);

-- RLS das novas tabelas (isolamento por empresa e por função).
do $r$
declare t text;
begin
  foreach t in array array['equipment_stock','tickets','ticket_events','email_outbox'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon', t);
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
    execute format('drop policy if exists ro_%s_sel on public.%I', t, t);
    execute format('drop policy if exists ro_%s_ins on public.%I', t, t);
    execute format('drop policy if exists ro_%s_upd on public.%I', t, t);
    execute format('drop policy if exists ro_%s_del on public.%I', t, t);
    execute format('drop trigger if exists trg_audit on public.%I', t);
    execute format('create trigger trg_audit after insert or update or delete on public.%I for each row execute function public.audit_row()', t);
  end loop;
end $r$;
create policy ro_equipment_stock_sel on public.equipment_stock for select to authenticated using (public.has_role(tenant_id, '{owner,commercial,financial,installer}'));
create policy ro_equipment_stock_ins on public.equipment_stock for insert to authenticated with check (public.has_role(tenant_id, '{owner,commercial}'));
create policy ro_equipment_stock_upd on public.equipment_stock for update to authenticated using (public.has_role(tenant_id, '{owner,commercial,installer}')) with check (public.has_role(tenant_id, '{owner,commercial,installer}'));
create policy ro_equipment_stock_del on public.equipment_stock for delete to authenticated using (public.has_role(tenant_id, '{owner}'));
create policy ro_tickets_sel on public.tickets for select to authenticated using (public.has_role(tenant_id, '{owner,commercial,financial}') or (assignee_user_id = auth.uid() and public.has_role(tenant_id, '{installer}')));
create policy ro_tickets_ins on public.tickets for insert to authenticated with check (public.has_role(tenant_id, '{owner,commercial,financial}'));
create policy ro_tickets_upd on public.tickets for update to authenticated using (public.has_role(tenant_id, '{owner,commercial,financial}') or (assignee_user_id = auth.uid() and public.has_role(tenant_id, '{installer}')))
  with check (public.has_role(tenant_id, '{owner,commercial,financial,installer}'));
create policy ro_tickets_del on public.tickets for delete to authenticated using (public.has_role(tenant_id, '{owner}'));
create policy ro_ticket_events_sel on public.ticket_events for select to authenticated using (exists (select 1 from public.tickets k where k.id = ticket_id));
create policy ro_ticket_events_ins on public.ticket_events for insert to authenticated with check (
  public.has_role(tenant_id, '{owner,commercial,financial,installer}') and exists (select 1 from public.tickets k where k.id = ticket_id and k.tenant_id = ticket_events.tenant_id));
create policy ro_email_outbox_sel on public.email_outbox for select to authenticated using (public.has_role(tenant_id, '{owner,commercial}'));
create policy ro_email_outbox_upd on public.email_outbox for update to authenticated using (public.has_role(tenant_id, '{owner}')) with check (public.has_role(tenant_id, '{owner}'));
drop trigger if exists trg_touch on public.equipment_stock;
create trigger trg_touch before update on public.equipment_stock for each row execute function public.touch_updated_at();
drop trigger if exists trg_touch on public.tickets;
create trigger trg_touch before update on public.tickets for each row execute function public.touch_updated_at();

-- 10) Arquivos privados (documentos dos veículos, fotos de instalação, anexos de tickets) — até 10 MB.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('ops-files', 'ops-files', false, 10485760, array['application/pdf','image/jpeg','image/png','image/webp'])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;
drop policy if exists ro_ops_read on storage.objects;
drop policy if exists ro_ops_write on storage.objects;
create policy ro_ops_read on storage.objects for select to authenticated
  using (bucket_id = 'ops-files' and public.has_role(public.storage_tenant(name), '{owner,commercial,financial,installer}'));
create policy ro_ops_write on storage.objects for insert to authenticated
  with check (bucket_id = 'ops-files' and public.has_role(public.storage_tenant(name), '{owner,commercial,financial,installer}'));

-- 11) Vencimento: dia permitido, limitado ao fim do mês (meses curtos).
create or replace function public.due_date_in(p_month date, p_day int) returns date language sql immutable as $$
  select make_date(extract(year from p_month)::int, extract(month from p_month)::int,
    least(p_day, extract(day from (date_trunc('month', p_month) + interval '1 month - 1 day'))::int));
$$;
-- 1ª cobrança: primeiro vencimento no dia escolhido a partir de 1 mês após a ativação (1ª mensalidade grátis).
create or replace function public.first_charge_date(p_activation date, p_day int) returns date language plpgsql immutable as $$
declare base date := (p_activation + interval '1 month')::date; d date;
begin
  d := public.due_date_in(base, p_day);
  if d < base then d := public.due_date_in((base + interval '1 month')::date, p_day); end if;
  return d;
end $$;

-- 12) Instalação parcial por veículo (frotas): registra equipamento e ativa o veículo.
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
    odometer_start = coalesce(nullif(p_data->>'odometer_start','')::int, odometer_start), status = 'active', installed_at = now()
  where id = p_vehicle;
  update public.equipment_stock set status = 'installed', vehicle_id = p_vehicle
    where tenant_id = v.tenant_id and ((kind = 'tracker' and identifier = v_imei) or (kind = 'chip' and identifier = nullif(p_data->>'iccid','')));
  if v.quote_id is not null then perform public.log_event(v.quote_id, 'vehicle_installed', 'Veículo instalado: ' || coalesce(v.plate, v.nickname, v.id::text), null); end if;
end $$;
revoke all on function public.staff_install_vehicle(uuid, jsonb) from public, anon;
grant execute on function public.staff_install_vehicle(uuid, jsonb) to authenticated;

-- 13) Conclusão: aceita veículos já instalados individualmente e gera cobranças nos dias permitidos.
create or replace function public.staff_complete_installation(p_quote uuid, p_vehicles jsonb, p_notes text)
returns void language plpgsql security definer set search_path = public as $$
declare v public.installations; q public.quotes; el jsonb; i int; v_monthly bigint; v_day date := current_date; v_due int; v_first date;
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
  if exists (select 1 from public.vehicles where quote_id = p_quote and status <> 'active') then
    raise exception 'Todos os veículos do contrato precisam de equipamento registrado';
  end if;
  update public.installations set status = 'done', completed_at = now(), completed_by = auth.uid(), notes = coalesce(p_notes, notes) where id = v.id;
  update public.customers set status = 'active' where id = q.customer_id;
  perform set_config('app.bypass', 'on', true);
  update public.quotes set installation_status = 'done', client_status = 'active', pipeline_stage = 'ativo' where id = p_quote;
  perform set_config('app.bypass', 'off', true);
  v_monthly := coalesce(q.monthly_total_cents, 0);
  v_due := nullif(q.contract_data->>'due_day', '')::int;
  if v_due is null or not (v_due = any (coalesce((select due_days from public.tenant_settings where tenant_id = q.tenant_id), '{1,5,10,15,20,25,30}'))) then
    v_due := least(extract(day from v_day)::int, 30);
  end if;
  v_first := public.first_charge_date(v_day, v_due);
  if q.billing_start_month is not null and q.billing_start_month > v_first then v_first := public.due_date_in(q.billing_start_month, v_due); end if;
  insert into public.payments(tenant_id, quote_id, customer_id, kind, installment, amount_cents, due_date, status, notes)
  values (q.tenant_id, q.id, q.customer_id, 'monthly', 1, 0, v_day, 'waived', 'Primeira mensalidade grátis (campanha)')
  on conflict do nothing;
  for i in 2..q.term_months loop
    insert into public.payments(tenant_id, quote_id, customer_id, kind, installment, amount_cents, due_date, txid)
    values (q.tenant_id, q.id, q.customer_id, 'monthly', i, v_monthly,
            public.due_date_in((date_trunc('month', v_first) + make_interval(months => i - 2))::date, v_due),
            left(regexp_replace(q.code, '[^A-Za-z0-9]', '', 'g') || 'M' || i, 25))
    on conflict do nothing;
  end loop;
  perform public.log_event(p_quote, 'installation_done', 'Instalação concluída e cliente ativado', null);
end $$;

-- 14) Frota grande: aprovação comercial com margem não bloqueada e equipamentos disponíveis em estoque.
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
  select f.snapshot->'result'->'tiers'->coalesce(q.selected_tier, 'essencial')->'internal'->>'status' into st from public.quote_financials f where f.quote_id = p_quote;
  if st = 'blocked' then raise exception 'Margem abaixo do mínimo: ajuste a proposta antes de aprovar'; end if;
  perform set_config('app.bypass', 'on', true);
  update public.quotes set fleet_approved_at = now(), fleet_approved_by = auth.uid() where id = p_quote;
  perform set_config('app.bypass', 'off', true);
  perform public.log_event(p_quote, 'fleet_approved', 'Frota aprovada comercialmente (' || n || ' veículos; estoque conferido)', null);
end $$;
revoke all on function public.staff_approve_fleet(uuid) from public, anon;
grant execute on function public.staff_approve_fleet(uuid) to authenticated;

-- 15) Pagamento aprovado: e-mail ao cliente (quando houver e-mail) entra na fila.
create or replace function public.queue_payment_email() returns trigger language plpgsql security definer set search_path = public as $$
declare c public.customers; qc text;
begin
  if new.kind = 'adhesion' and new.status in ('approved','rejected') and old.status is distinct from new.status then
    select * into c from public.customers where id = new.customer_id;
    select code into qc from public.quotes where id = new.quote_id;
    if c.email is not null then
      insert into public.email_outbox(tenant_id, quote_id, to_email, subject, body)
      values (new.tenant_id, new.quote_id, c.email,
        case new.status when 'approved' then 'Pagamento confirmado — ' || qc else 'Comprovante não aprovado — ' || qc end,
        case new.status when 'approved' then 'Olá, ' || c.name || '! Confirmamos o pagamento da adesão. Acesse o link individual da sua proposta para cadastrar os veículos e agendar a instalação.'
             else 'Olá, ' || c.name || '. Não foi possível confirmar seu comprovante: ' || coalesce(new.rejection_reason, '') || '. Envie um novo comprovante pelo link da sua proposta.' end);
    end if;
    perform public.notify(new.tenant_id, 'payment_' || new.status, case new.status when 'approved' then 'Pagamento aprovado' else 'Pagamento rejeitado' end,
      coalesce(c.name, '') || ' — ' || coalesce(qc, ''), '/admin/pagamentos');
  end if;
  return new;
end $$;
drop trigger if exists trg_payment_email on public.payments;
create trigger trg_payment_email after update on public.payments for each row execute function public.queue_payment_email();

-- 16) Checklist/fotos/responsável da instalação editáveis pela equipe (status e datas continuam só pelas funções).
grant update (responsible, checklist, photo_paths, notes) on public.installations to authenticated;
drop policy if exists ro_inst_upd_ops on public.installations;
create policy ro_inst_upd_ops on public.installations for update to authenticated using (
  public.has_role(tenant_id, '{owner,commercial}') or (installer_user_id = auth.uid() and public.has_role(tenant_id, '{installer}')))
  with check (public.has_role(tenant_id, '{owner,commercial,installer}'));

-- Funções de gatilho não são chamáveis diretamente.
revoke execute on function public.protect_payment(), public.queue_payment_email() from public, anon, authenticated;
