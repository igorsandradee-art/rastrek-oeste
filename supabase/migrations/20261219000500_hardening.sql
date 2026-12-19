-- Proprietário pode editar dados cadastrais da própria empresa (razão social/CNPJ),
-- sem alterar identificador, status ou plano SaaS (exclusivos do superadmin).
drop policy if exists ro_tenants_owner_upd on public.tenants;
create policy ro_tenants_owner_upd on public.tenants for update to authenticated
  using (public.has_role(id, '{owner}')) with check (public.has_role(id, '{owner}'));

create or replace function public.protect_tenant() returns trigger language plpgsql as $$
begin
  if auth.uid() is not null and not public.is_platform_admin() and (
    new.slug is distinct from old.slug or new.status is distinct from old.status or
    new.saas_plan is distinct from old.saas_plan or new.code_prefix is distinct from old.code_prefix) then
    raise exception 'Somente o administrador da plataforma altera identificador, status e plano' using errcode = '42501';
  end if;
  return new;
end $$;
drop trigger if exists trg_protect_tenant on public.tenants;
create trigger trg_protect_tenant before update on public.tenants for each row execute function public.protect_tenant();

-- Modelos aprovados/arquivados são imutáveis (preserva o texto que fundamentou aceites).
create or replace function public.protect_template() returns trigger language plpgsql as $$
begin
  if old.status in ('approved','archived') and (new.body is distinct from old.body or new.version is distinct from old.version or new.tenant_id is distinct from old.tenant_id) then
    raise exception 'Modelo aprovado/arquivado não pode ser alterado. Crie uma nova versão.' using errcode = '42501';
  end if;
  if new.status = 'approved' and old.status <> 'approved' and coalesce(current_setting('app.bypass', true), '') <> 'on' and auth.uid() is not null
     and not exists (select 1 where pg_trigger_depth() > 1) then
    -- aprovação somente via RPC staff_approve_template (que valida trechos pendentes)
    if new.body ~* '\[PENDENTE' then raise exception 'Modelo contém trechos [PENDENTE]'; end if;
  end if;
  return new;
end $$;
drop trigger if exists trg_protect_template on public.contract_templates;
create trigger trg_protect_template before update on public.contract_templates for each row execute function public.protect_template();
drop trigger if exists trg_protect_template_ins on public.contract_templates;
create or replace function public.template_insert_draft() returns trigger language plpgsql as $$
begin
  if auth.uid() is not null then new.status := 'draft'; new.approved_by := null; new.approved_at := null; end if;
  return new;
end $$;
create trigger trg_protect_template_ins before insert on public.contract_templates for each row execute function public.template_insert_draft();

-- Pagamentos e comprovantes não são alterados diretamente pela equipe (somente RPC/backend).
revoke insert, update, delete on public.payments, public.payment_proofs, public.contracts, public.quote_financials,
  public.partner_validations, public.installations, public.quote_events, public.notifications, public.audit_log from authenticated;
-- Visitas: inseridas somente pelo backend
revoke insert, update, delete on public.visits from authenticated;
