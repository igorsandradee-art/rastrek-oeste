-- Buckets: catálogo/identidade públicos (imagens), comprovantes PRIVADOS.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values
  ('catalog', 'catalog', true, 3145728, array['image/webp','image/png','image/jpeg','image/svg+xml']),
  ('branding', 'branding', true, 3145728, array['image/webp','image/png','image/jpeg','image/svg+xml']),
  ('payment-proofs', 'payment-proofs', false, 5242880, array['application/pdf','image/jpeg','image/png'])
on conflict (id) do update set public = excluded.public, file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

-- Caminho obrigatório: <tenant_id>/<arquivo>
create or replace function public.storage_tenant(p_name text) returns uuid language sql immutable as $$
  select case when split_part(p_name, '/', 1) ~ '^[0-9a-f-]{36}$' then split_part(p_name, '/', 1)::uuid end;
$$;

do $$ declare r record; begin
  for r in select policyname from pg_policies where schemaname = 'storage' and tablename = 'objects' and policyname like 'ro_%' loop
    execute format('drop policy %I on storage.objects', r.policyname);
  end loop;
end $$;

create policy ro_media_write on storage.objects for insert to authenticated
  with check (bucket_id in ('catalog','branding') and public.has_role(public.storage_tenant(name), '{owner,commercial}'));
create policy ro_media_update on storage.objects for update to authenticated
  using (bucket_id in ('catalog','branding') and public.has_role(public.storage_tenant(name), '{owner,commercial}'));
create policy ro_media_delete on storage.objects for delete to authenticated
  using (bucket_id in ('catalog','branding') and public.has_role(public.storage_tenant(name), '{owner}'));
-- Comprovantes: leitura somente proprietário/financeiro do tenant. Upload apenas via URL assinada emitida pelo backend.
create policy ro_proofs_read on storage.objects for select to authenticated
  using (bucket_id = 'payment-proofs' and public.has_role(public.storage_tenant(name), '{owner,financial}'));
