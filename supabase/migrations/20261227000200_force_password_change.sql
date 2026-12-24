-- Troca obrigatória de senha no primeiro acesso (senha provisória).
-- O registro guarda apenas o hash da senha provisória; quando o usuário troca a senha, o hash muda e a exigência cai sozinha.
create schema if not exists private;
revoke all on schema private from public;
create table if not exists private.password_change_required (
  user_id uuid primary key references auth.users(id) on delete cascade,
  temp_hash text not null,
  created_at timestamptz not null default now()
);
revoke all on private.password_change_required from public;

create or replace function public.password_change_pending_for(p_user uuid) returns boolean
language sql stable security definer set search_path = public, private as $$
  select exists (select 1 from private.password_change_required r join auth.users u on u.id = r.user_id
                 where r.user_id = p_user and u.encrypted_password is not distinct from r.temp_hash);
$$;
revoke all on function public.password_change_pending_for(uuid) from public, anon, authenticated;

create or replace function public.my_password_change_required() returns boolean
language sql stable security definer set search_path = public as $$ select public.password_change_pending_for(auth.uid()); $$;
revoke all on function public.my_password_change_required() from public, anon;
grant execute on function public.my_password_change_required() to authenticated;

-- Enquanto a senha provisória não for trocada, nenhum acesso a dados da empresa é concedido.
create or replace function public.has_role(p_tenant uuid, p_roles text[] default null) returns boolean
language sql stable security definer set search_path = public as $$
  select not public.password_change_pending_for(auth.uid()) and (public.is_platform_admin() or exists (
    select 1 from public.tenant_members m
    where m.tenant_id = p_tenant and m.user_id = auth.uid() and m.active
      and (p_roles is null or m.role = any(p_roles))
  ));
$$;
