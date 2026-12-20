-- Primeiro acesso: SOMENTE o e-mail oficial do proprietário (rastrekoeste@gmail.com) vira
-- automaticamente proprietário da Rastrek Oeste e superadmin, e só depois de o e-mail estar
-- confirmado (convite aceito ou "Auto Confirm User" no painel do Supabase).
-- Qualquer outro usuário criado no Auth NÃO recebe acesso: precisa ser convidado no painel.
-- Cadastro público fica desativado (disable_signup).
create table if not exists public.bootstrap_state (
  id boolean primary key default true check (id),
  owner_pending boolean not null default true
);
alter table public.bootstrap_state add column if not exists owner_email text not null default 'rastrekoeste@gmail.com';
alter table public.bootstrap_state enable row level security;
revoke all on public.bootstrap_state from anon, authenticated;
insert into public.bootstrap_state(id, owner_pending)
select true, not exists (select 1 from public.tenant_members where role = 'owner')
on conflict (id) do nothing;

create or replace function public.bootstrap_first_owner()
returns trigger language plpgsql security definer set search_path = public as $$
declare t uuid; v_owner text;
begin
  select lower(owner_email) into v_owner from public.bootstrap_state where id;
  -- Apenas o e-mail autorizado, e apenas com e-mail confirmado.
  if v_owner is null or lower(coalesce(new.email, '')) <> v_owner or new.email_confirmed_at is null then
    return new;
  end if;
  select id into t from public.tenants where slug = 'rastrek-oeste';
  if t is null then return new; end if;
  insert into public.tenant_members(tenant_id, user_id, role, email, display_name, active)
  values (t, new.id, 'owner', new.email, 'Proprietário', true)
  on conflict (tenant_id, user_id) do update set role = 'owner', active = true;
  insert into public.platform_admins(user_id) values (new.id) on conflict do nothing;
  update public.bootstrap_state set owner_pending = false where id;
  return new;
end $$;
revoke execute on function public.bootstrap_first_owner() from public, anon, authenticated;

drop trigger if exists ro_bootstrap_first_owner on auth.users;
create trigger ro_bootstrap_first_owner after insert or update of email, email_confirmed_at on auth.users
  for each row execute function public.bootstrap_first_owner();
