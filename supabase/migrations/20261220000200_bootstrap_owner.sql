-- Primeiro acesso: o PRIMEIRO usuário criado no painel do Supabase (Authentication → Add user)
-- vira proprietário da Rastrek Oeste e superadmin. Funciona uma única vez; cadastro público fica desativado.
create table if not exists public.bootstrap_state (
  id boolean primary key default true check (id),
  owner_pending boolean not null default true
);
alter table public.bootstrap_state enable row level security;
revoke all on public.bootstrap_state from anon, authenticated;
insert into public.bootstrap_state(id, owner_pending)
select true, not exists (select 1 from public.tenant_members where role = 'owner')
on conflict (id) do nothing;

create or replace function public.bootstrap_first_owner()
returns trigger language plpgsql security definer set search_path = public as $$
declare t uuid;
begin
  if not coalesce((select owner_pending from public.bootstrap_state where id), false) then return new; end if;
  select id into t from public.tenants where slug = 'rastrek-oeste';
  if t is null or exists (select 1 from public.tenant_members where tenant_id = t and role = 'owner') then
    update public.bootstrap_state set owner_pending = false where id; return new;
  end if;
  insert into public.tenant_members(tenant_id, user_id, role, email, display_name)
  values (t, new.id, 'owner', new.email, 'Proprietário') on conflict do nothing;
  insert into public.platform_admins(user_id) values (new.id) on conflict do nothing;
  update public.bootstrap_state set owner_pending = false where id;
  return new;
end $$;
revoke execute on function public.bootstrap_first_owner() from public, anon, authenticated;

drop trigger if exists ro_bootstrap_first_owner on auth.users;
create trigger ro_bootstrap_first_owner after insert on auth.users
  for each row execute function public.bootstrap_first_owner();
