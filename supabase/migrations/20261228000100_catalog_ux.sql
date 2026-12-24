-- Catálogo por categoria, marca, modelo, geração e ano; imagem do guincho configurável.
alter table public.vehicle_models add column if not exists generation text;
alter table public.vehicle_models drop constraint if exists vehicle_models_brand_id_category_id_name_key;
create unique index if not exists vehicle_models_brand_cat_name_gen_uniq on public.vehicle_models(brand_id, category_id, name, coalesce(generation, ''));
alter table public.tenant_settings add column if not exists tow_image_url text;
alter table public.tenant_settings add column if not exists tow_image_credit text;
