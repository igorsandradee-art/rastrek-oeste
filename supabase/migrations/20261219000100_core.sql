-- RASTREK OESTE 3.0 — núcleo multi-tenant
-- Migração NÃO destrutiva: somente CREATE ... IF NOT EXISTS / CREATE OR REPLACE.
-- Valores monetários em centavos (bigint). Percentuais em pontos-base (1% = 100).

create extension if not exists pgcrypto;

-- ============================================================
-- TENANTS, MEMBROS E PERMISSÕES
-- ============================================================
create table if not exists public.tenants (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique check (slug ~ '^[a-z0-9-]{3,40}$'),
  name text not null,
  legal_name text,
  document text,
  code_prefix text not null default 'RO' check (code_prefix ~ '^[A-Z]{2,4}$'),
  status text not null default 'active' check (status in ('active','inactive','suspended')),
  saas_plan text,                      -- reservado: assinatura SaaS futura
  created_at timestamptz not null default now()
);

create table if not exists public.tenant_domains (
  domain text primary key,
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  created_at timestamptz not null default now()
);

create table if not exists public.platform_admins (
  user_id uuid primary key references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);

create table if not exists public.tenant_members (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role text not null check (role in ('owner','commercial','financial','installer')),
  display_name text,
  email text,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  unique (tenant_id, user_id)
);
create index if not exists tenant_members_user_idx on public.tenant_members(user_id);

create or replace function public.is_platform_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.platform_admins where user_id = auth.uid());
$$;

create or replace function public.has_role(p_tenant uuid, p_roles text[] default null) returns boolean
language sql stable security definer set search_path = public as $$
  select public.is_platform_admin() or exists (
    select 1 from public.tenant_members m
    where m.tenant_id = p_tenant and m.user_id = auth.uid() and m.active
      and (p_roles is null or m.role = any(p_roles))
  );
$$;

create or replace function public.require_role(p_tenant uuid, p_roles text[]) returns void
language plpgsql stable security definer set search_path = public as $$
begin
  if auth.uid() is null or not public.has_role(p_tenant, p_roles) then
    raise exception 'permission denied' using errcode = '42501';
  end if;
end $$;

-- ============================================================
-- CONFIGURAÇÕES DO TENANT
-- ============================================================
create table if not exists public.tenant_settings (
  tenant_id uuid primary key references public.tenants(id) on delete cascade,
  brand_name text not null default 'Rastrek Oeste',
  slogan text default 'Onde você for, a Rastrek vai com você',
  about_text text,
  whatsapp text,             -- somente dígitos com DDI, ex.: 5577999999999
  email text,
  phone text,
  address text,
  city text,
  state text,
  instagram text,
  website text,
  logo_url text,
  logo_light_url text,
  proposal_validity_days int not null default 7 check (proposal_validity_days between 1 and 90),
  link_expiry_days int not null default 90 check (link_expiry_days between 7 and 730),
  partner_validation_hours int not null default 24 check (partner_validation_hours between 1 and 720),
  min_margin_cents bigint not null default 3000,
  discounts_enabled boolean not null default false,
  discount_stacking boolean not null default false,
  max_discount_bp int not null default 3000,
  allowed_terms int[] not null default '{12,24}',
  default_term int not null default 24,
  max_vehicles_auto int not null default 49,
  pix_key text,
  pix_key_type text check (pix_key_type in ('cpf','cnpj','email','phone','random')),
  pix_beneficiary text,
  pix_city text,
  pix_instructions text,
  consent_version text not null default '1',
  consent_text text not null default 'Autorizo a Rastrek Oeste a utilizar meus dados para elaborar e enviar esta proposta e entrar em contato por WhatsApp, conforme a Lei Geral de Proteção de Dados (Lei 13.709/2018).',
  privacy_text text,
  updated_at timestamptz not null default now()
);

create table if not exists public.vehicle_categories (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  slug text not null,
  name text not null,
  kind text not null default 'car' check (kind in ('moto','car','suv','truck','tractor','machine','boat','jetski','tag','other')),
  pricing_mode text not null default 'auto' check (pricing_mode in ('auto','custom')),
  premium_enabled boolean not null default false,
  generic_image_url text,
  sort int not null default 0,
  active boolean not null default true,
  unique (tenant_id, slug)
);

create table if not exists public.vehicle_brands (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  name text not null,
  logo_url text,
  active boolean not null default true
);
create unique index if not exists vehicle_brands_name_uq on public.vehicle_brands(tenant_id, lower(name));

create table if not exists public.vehicle_models (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  brand_id uuid not null references public.vehicle_brands(id) on delete cascade,
  category_id uuid not null references public.vehicle_categories(id) on delete restrict,
  name text not null,
  year_from int,
  year_to int,
  image_url text,
  image_credit text,
  active boolean not null default true,
  unique (brand_id, category_id, name)
);
create index if not exists vehicle_models_tenant_idx on public.vehicle_models(tenant_id, category_id);

create table if not exists public.price_rules (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  category_id uuid not null references public.vehicle_categories(id) on delete cascade,
  tier text not null check (tier in ('essencial','premium')),
  channel text not null check (channel in ('conventional','xgs','marte','combo')),
  term_months int not null check (term_months between 1 and 60),
  adhesion_cents bigint not null check (adhesion_cents >= 0),
  monthly_cents bigint not null check (monthly_cents >= 0),
  active boolean not null default true,
  updated_at timestamptz not null default now(),
  unique (tenant_id, category_id, tier, channel, term_months)
);

create table if not exists public.tenant_costs (
  tenant_id uuid primary key references public.tenants(id) on delete cascade,
  franchise_monthly_cents bigint not null default 0,
  chip_unit_monthly_cents bigint not null default 0,
  chip_count int not null default 0,
  equipment_cents bigint not null default 0,
  installation_cents bigint not null default 0,
  freight_cents bigint not null default 0,
  blocker_cents bigint not null default 0,
  tow_monthly_cents bigint not null default 0,
  premium_op_includes_tow boolean not null default true,
  op_monthly_essencial_cents bigint not null default 0,
  op_monthly_premium_cents bigint not null default 0,
  tax_bp int not null default 0,
  commission_bp int not null default 0,
  reserve_bp int not null default 0,
  other_per_vehicle_cents bigint not null default 0,
  other_fixed_monthly_cents bigint not null default 0,
  pending_notes text,
  updated_at timestamptz not null default now()
);

create table if not exists public.category_costs (
  category_id uuid primary key references public.vehicle_categories(id) on delete cascade,
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  equipment_cents bigint,
  installation_cents bigint,
  op_monthly_essencial_cents bigint,
  op_monthly_premium_cents bigint
);

create table if not exists public.discount_rules (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  name text not null,
  kind text not null check (kind in ('quantity','category','partner','term','campaign')),
  min_qty int,
  max_qty int,
  category_id uuid references public.vehicle_categories(id) on delete cascade,
  channel text check (channel in ('conventional','xgs','marte','combo')),
  term_months int,
  percent_bp int not null default 0 check (percent_bp between 0 and 10000),
  applies_to text not null default 'monthly' check (applies_to in ('monthly','adhesion','both')),
  stackable boolean not null default false,
  requires_custom boolean not null default false,
  starts_at timestamptz,
  ends_at timestamptz,
  budget_cents bigint,
  active boolean not null default false,
  sort int not null default 0,
  created_at timestamptz not null default now()
);

create table if not exists public.campaigns (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  name text not null,
  headline text,
  description text,
  starts_at timestamptz,
  ends_at timestamptz,
  budget_cents bigint,
  max_contracts int,
  active boolean not null default true,
  created_at timestamptz not null default now()
);

create table if not exists public.benefits (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  scope text not null check (scope in ('essencial','premium','campaign','general')),
  title text not null,
  description text,
  conditional boolean not null default false,
  condition_note text,
  icon text,
  sort int not null default 0,
  active boolean not null default true
);

create table if not exists public.faqs (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  question text not null,
  answer text not null,
  sort int not null default 0,
  active boolean not null default true
);

create table if not exists public.partners (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  slug text not null,
  name text not null,
  description text,
  website text,
  logo_url text,
  channel text check (channel in ('xgs','marte')),
  validation_required boolean not null default true,
  active boolean not null default true,
  unique (tenant_id, slug)
);

create table if not exists public.partner_offers (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  partner_id uuid not null references public.partners(id) on delete cascade,
  name text not null,
  price_cents bigint,          -- interno: nunca exibido no simulador público
  sort int not null default 0,
  active boolean not null default true
);

create table if not exists public.referral_links (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  code text not null check (code ~ '^[a-z0-9_-]{2,40}$'),
  name text not null,
  channel text not null default 'outro',
  utm_source text,
  utm_medium text,
  utm_campaign text,
  commission_type text not null default 'none' check (commission_type in ('none','percent','fixed')),
  commission_value bigint,
  notes text,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  unique (tenant_id, code)
);

create table if not exists public.visits (
  id bigserial primary key,
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  ref_code text,
  utm_source text,
  utm_medium text,
  utm_campaign text,
  path text,
  visitor_hash text,
  created_at timestamptz not null default now()
);
create index if not exists visits_tenant_idx on public.visits(tenant_id, created_at);

-- ============================================================
-- CLIENTES, ORÇAMENTOS E FLUXO COMERCIAL
-- ============================================================
create table if not exists public.customers (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  person_type text not null check (person_type in ('pf','pj')),
  name text not null,
  trade_name text,
  document text,
  responsible_name text,
  responsible_document text,
  email text,
  phone text,
  address_zip text,
  address_street text,
  address_number text,
  address_complement text,
  address_district text,
  address_city text,
  address_state text,
  status text not null default 'lead' check (status in ('lead','contracting','active','inactive')),
  notes text,
  anonymized_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index if not exists customers_document_uq on public.customers(tenant_id, document) where document is not null;

create table if not exists public.quotes (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  code text not null,
  token_hash text not null unique,
  link_expires_at timestamptz not null,
  valid_until timestamptz not null,
  customer_type text not null check (customer_type in ('pf','pj','frota')),
  contact_name text not null,
  company_name text,
  trade_name text,
  responsible_name text,
  document text,
  whatsapp text not null,
  email text,
  city text,
  partner_link text not null default 'none' check (partner_link in ('none','xgs','marte','combo')),
  partner_offer_label text,
  requested_channel text not null default 'conventional',
  channel text not null default 'conventional',
  term_months int not null,
  selected_tier text check (selected_tier in ('essencial','premium')),
  pricing jsonb not null,                 -- snapshot público (sem custos)
  has_custom_items boolean not null default false,
  adhesion_total_cents bigint,
  monthly_total_cents bigint,
  contract_total_cents bigint,
  quote_status text not null default 'generated' check (quote_status in ('generated','custom_analysis','negotiating','won','lost','expired')),
  pipeline_stage text not null default 'novo' check (pipeline_stage in ('novo','contato','negociacao','contratacao','pagamento','instalacao','ativo','perdido')),
  partner_status text not null default 'not_required' check (partner_status in ('not_required','pending','approved','rejected')),
  contract_status text not null default 'not_started' check (contract_status in ('not_started','data_pending','awaiting_template','awaiting_acceptance','accepted')),
  payment_status text not null default 'not_started' check (payment_status in ('not_started','awaiting','proof_received','in_review','approved','rejected')),
  installation_status text not null default 'not_released' check (installation_status in ('not_released','to_schedule','scheduled','done')),
  client_status text not null default 'lead' check (client_status in ('lead','active','inactive')),
  customer_id uuid references public.customers(id) on delete set null,
  ref_code text,
  utm_source text,
  utm_medium text,
  utm_campaign text,
  consent_at timestamptz,
  consent_version text,
  ip_hash text,
  user_agent text,
  is_manual boolean not null default false,
  margin_override boolean not null default false,
  created_by uuid references auth.users(id) on delete set null,
  assigned_to uuid references auth.users(id) on delete set null,
  lost_reason text,
  notes text,
  contract_data jsonb,                    -- dados do contratante/veículos enviados
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (tenant_id, code)
);
create index if not exists quotes_tenant_created_idx on public.quotes(tenant_id, created_at desc);
create index if not exists quotes_tenant_stage_idx on public.quotes(tenant_id, pipeline_stage);

create table if not exists public.quote_items (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  quote_id uuid not null references public.quotes(id) on delete cascade,
  category_id uuid references public.vehicle_categories(id) on delete set null,
  category_slug text,
  category_name text not null,
  brand_id uuid,
  brand_name text,
  model_id uuid,
  model_name text,
  year int,
  quantity int not null check (quantity between 1 and 5000),
  image_url text,
  is_generic_image boolean not null default true,
  pricing jsonb,
  sort int not null default 0
);
create index if not exists quote_items_quote_idx on public.quote_items(quote_id);

create table if not exists public.quote_financials (
  quote_id uuid primary key references public.quotes(id) on delete cascade,
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  snapshot jsonb not null,
  margin_ok boolean not null,
  computed_at timestamptz not null default now()
);

create table if not exists public.quote_events (
  id bigserial primary key,
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  quote_id uuid not null references public.quotes(id) on delete cascade,
  type text not null,
  message text,
  data jsonb,
  actor text not null default 'system' check (actor in ('client','staff','system')),
  actor_user_id uuid,
  created_at timestamptz not null default now()
);
create index if not exists quote_events_quote_idx on public.quote_events(quote_id, created_at);

create table if not exists public.partner_validations (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  quote_id uuid not null references public.quotes(id) on delete cascade,
  partner_slug text not null,
  offer_label text,
  status text not null default 'pending' check (status in ('pending','approved','rejected')),
  due_at timestamptz not null,
  decided_by uuid,
  decided_at timestamptz,
  decision_notes text,
  created_at timestamptz not null default now()
);
create index if not exists partner_validations_tenant_idx on public.partner_validations(tenant_id, status);

create table if not exists public.contract_templates (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  name text not null,
  version int not null default 1,
  body text not null,
  status text not null default 'draft' check (status in ('draft','approved','archived')),
  approved_by uuid,
  approved_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.contracts (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  quote_id uuid not null unique references public.quotes(id) on delete restrict,
  customer_id uuid references public.customers(id) on delete set null,
  template_id uuid references public.contract_templates(id),
  template_version int,
  rendered_body text not null,
  body_sha256 text not null,
  status text not null default 'awaiting_acceptance' check (status in ('awaiting_acceptance','accepted','cancelled')),
  accepted_at timestamptz,
  accepted_ip_hash text,
  accepted_user_agent text,
  accepted_name text,
  accepted_document text,
  evidence jsonb,
  created_at timestamptz not null default now()
);

create table if not exists public.vehicles (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  customer_id uuid references public.customers(id) on delete set null,
  quote_id uuid references public.quotes(id) on delete set null,
  quote_item_id uuid references public.quote_items(id) on delete set null,
  category_id uuid references public.vehicle_categories(id) on delete set null,
  category_name text,
  brand_name text,
  model_name text,
  year int,
  plate text,
  color text,
  chassis text,
  renavam text,
  tier text,
  status text not null default 'pending_install' check (status in ('pending_install','active','inactive')),
  equipment_imei text,
  chip_iccid text,
  chip_line text,
  installed_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists vehicles_tenant_idx on public.vehicles(tenant_id, status);
create index if not exists vehicles_quote_idx on public.vehicles(quote_id);

create table if not exists public.payments (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  quote_id uuid not null references public.quotes(id) on delete restrict,
  contract_id uuid references public.contracts(id) on delete set null,
  customer_id uuid references public.customers(id) on delete set null,
  kind text not null check (kind in ('adhesion','monthly')),
  installment int not null default 0,
  amount_cents bigint not null check (amount_cents >= 0),
  due_date date,
  status text not null default 'awaiting' check (status in ('awaiting','proof_received','in_review','approved','rejected','waived','cancelled')),
  txid text,
  bank_confirmed_at timestamptz,
  approved_by uuid,
  approved_at timestamptz,
  rejection_reason text,
  notes text,
  created_at timestamptz not null default now(),
  unique (quote_id, kind, installment)
);
create index if not exists payments_tenant_idx on public.payments(tenant_id, status, due_date);

create table if not exists public.payment_proofs (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  payment_id uuid not null references public.payments(id) on delete cascade,
  storage_path text not null,
  mime text not null check (mime in ('application/pdf','image/jpeg','image/png')),
  size_bytes int not null check (size_bytes between 1 and 5242880),
  sha256 text not null,
  status text not null default 'received' check (status in ('received','approved','rejected')),
  review_notes text,
  reviewed_by uuid,
  reviewed_at timestamptz,
  created_at timestamptz not null default now(),
  unique (tenant_id, sha256)
);

create table if not exists public.installations (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  quote_id uuid not null unique references public.quotes(id) on delete restrict,
  customer_id uuid references public.customers(id) on delete set null,
  status text not null default 'to_schedule' check (status in ('to_schedule','scheduled','done','cancelled')),
  address text,
  scheduled_date date,
  scheduled_time text,
  installer_user_id uuid references auth.users(id) on delete set null,
  notes text,
  completed_at timestamptz,
  completed_by uuid,
  created_at timestamptz not null default now()
);
create index if not exists installations_tenant_idx on public.installations(tenant_id, status, scheduled_date);

create table if not exists public.notifications (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  user_id uuid,
  type text not null,
  title text not null,
  body text,
  link text,
  read_by uuid[] not null default '{}',
  created_at timestamptz not null default now()
);
create index if not exists notifications_tenant_idx on public.notifications(tenant_id, created_at desc);

create table if not exists public.audit_log (
  id bigserial primary key,
  tenant_id uuid,
  actor_user_id uuid,
  table_name text not null,
  record_id text,
  action text not null,
  old_data jsonb,
  new_data jsonb,
  created_at timestamptz not null default now()
);
create index if not exists audit_log_tenant_idx on public.audit_log(tenant_id, created_at desc);

create table if not exists public.rate_limits (
  key text primary key,
  window_start timestamptz not null,
  hits int not null
);

-- ============================================================
-- FUNÇÕES AUXILIARES
-- ============================================================
create or replace function public.touch_updated_at() returns trigger language plpgsql as $$
begin new.updated_at := now(); return new; end $$;

do $$ declare t text; begin
  foreach t in array array['tenant_settings','customers','quotes','contract_templates','price_rules','tenant_costs'] loop
    execute format('drop trigger if exists trg_touch on public.%I', t);
    execute format('create trigger trg_touch before update on public.%I for each row execute function public.touch_updated_at()', t);
  end loop;
end $$;

create or replace function public.audit_row() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_tenant uuid; v_id text; v_old jsonb; v_new jsonb;
begin
  if tg_op in ('UPDATE','DELETE') then v_old := to_jsonb(old); end if;
  if tg_op in ('INSERT','UPDATE') then v_new := to_jsonb(new); end if;
  v_tenant := coalesce((v_new->>'tenant_id')::uuid, (v_old->>'tenant_id')::uuid);
  v_id := coalesce(v_new->>'id', v_old->>'id', v_new->>'tenant_id', v_old->>'tenant_id', v_new->>'quote_id', v_new->>'category_id');
  insert into public.audit_log(tenant_id, actor_user_id, table_name, record_id, action, old_data, new_data)
  values (v_tenant, auth.uid(), tg_table_name, v_id, lower(tg_op), v_old, v_new);
  return coalesce(new, old);
end $$;

do $$ declare t text; begin
  foreach t in array array['tenant_settings','tenant_costs','category_costs','price_rules','discount_rules','benefits','campaigns','partners','partner_offers',
    'contract_templates','contracts','payments','payment_proofs','installations','partner_validations','tenant_members','customers','vehicles','referral_links'] loop
    execute format('drop trigger if exists trg_audit on public.%I', t);
    execute format('create trigger trg_audit after insert or update or delete on public.%I for each row execute function public.audit_row()', t);
  end loop;
end $$;

-- Impede que a equipe altere diretamente preços/condições aceitas de um orçamento.
-- Alterações de condições só ocorrem pelo backend (service_role) ou RPCs autorizadas.
create or replace function public.protect_quote() returns trigger language plpgsql as $$
begin
  if auth.uid() is not null and coalesce(current_setting('app.bypass', true), '') <> 'on' then
    if new.pricing is distinct from old.pricing or new.channel is distinct from old.channel
      or new.term_months is distinct from old.term_months or new.selected_tier is distinct from old.selected_tier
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
drop trigger if exists trg_protect_quote on public.quotes;
create trigger trg_protect_quote before update on public.quotes for each row execute function public.protect_quote();

create or replace function public.protect_contract() returns trigger language plpgsql as $$
begin
  if old.status = 'accepted' and (new.rendered_body is distinct from old.rendered_body or new.body_sha256 is distinct from old.body_sha256
     or new.accepted_at is distinct from old.accepted_at or new.evidence is distinct from old.evidence) then
    raise exception 'Contrato aceito é imutável' using errcode = '42501';
  end if;
  return new;
end $$;
drop trigger if exists trg_protect_contract on public.contracts;
create trigger trg_protect_contract before update on public.contracts for each row execute function public.protect_contract();

-- Rate limit (usado somente pelo backend com service_role)
create or replace function public.rate_limit_hit(p_key text, p_limit int, p_window_seconds int) returns boolean
language plpgsql security definer set search_path = public as $$
declare v_hits int;
begin
  insert into public.rate_limits(key, window_start, hits) values (p_key, now(), 1)
  on conflict (key) do update set
    hits = case when rate_limits.window_start < now() - make_interval(secs => p_window_seconds) then 1 else rate_limits.hits + 1 end,
    window_start = case when rate_limits.window_start < now() - make_interval(secs => p_window_seconds) then now() else rate_limits.window_start end
  returning hits into v_hits;
  return v_hits <= p_limit;
end $$;
revoke all on function public.rate_limit_hit(text,int,int) from public, anon, authenticated;

create or replace function public.notify(p_tenant uuid, p_type text, p_title text, p_body text, p_link text) returns void
language sql security definer set search_path = public as $$
  insert into public.notifications(tenant_id, type, title, body, link) values (p_tenant, p_type, p_title, p_body, p_link);
$$;
revoke all on function public.notify(uuid,text,text,text,text) from public, anon, authenticated;

create or replace function public.log_event(p_quote uuid, p_type text, p_message text, p_data jsonb default null) returns void
language plpgsql security definer set search_path = public as $$
begin
  insert into public.quote_events(tenant_id, quote_id, type, message, data, actor, actor_user_id)
  select q.tenant_id, q.id, p_type, p_message, p_data, case when auth.uid() is null then 'system' else 'staff' end, auth.uid()
  from public.quotes q where q.id = p_quote;
end $$;
revoke all on function public.log_event(uuid,text,text,jsonb) from public, anon, authenticated;
