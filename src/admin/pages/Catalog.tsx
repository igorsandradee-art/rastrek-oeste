import { useEffect, useState } from 'react';
import { supabase } from '@/lib/supabase';
import { Segmented, Badge } from '@/components/ui';
import { VehicleImage, normalizeKind } from '@/components/vehicle/VehicleArt';
import { CrudPage } from '../components';
import { useAdmin } from '../ctx';

const KINDS = [['moto', 'Moto'], ['car', 'Carro'], ['suv', 'Caminhonete/SUV'], ['truck', 'Caminhão'], ['tractor', 'Trator'], ['machine', 'Máquina'], ['boat', 'Embarcação'], ['jetski', 'Jet ski'], ['tag', 'TAG'], ['other', 'Outro']].map(([value, label]) => ({ value, label }));

export default function Catalog() {
  const { tenant } = useAdmin();
  const [tab, setTab] = useState<'models' | 'brands' | 'categories'>('models');
  const [cats, setCats] = useState<any[]>([]); const [brands, setBrands] = useState<any[]>([]);
  useEffect(() => {
    if (!tenant) return;
    supabase.from('vehicle_categories').select('id,name,kind,generic_image_url').eq('tenant_id', tenant.id).order('sort').then((r) => setCats(r.data ?? []));
    supabase.from('vehicle_brands').select('id,name').eq('tenant_id', tenant.id).order('name').then((r) => setBrands(r.data ?? []));
  }, [tenant?.id, tab]);
  const catOpts = cats.map((c) => ({ value: c.id, label: c.name })); const brandOpts = brands.map((b) => ({ value: b.id, label: b.name }));
  return (
    <div>
      <Segmented className="mb-6" value={tab} onChange={setTab} options={[{ value: 'models', label: 'Modelos' }, { value: 'brands', label: 'Marcas' }, { value: 'categories', label: 'Categorias' }]} />
      {tab === 'models' && (
        <CrudPage table="vehicle_models" title="Modelos" order="name" editRoles={['owner', 'commercial']} searchKeys={['name']} exportName="modelos"
          subtitle="Organize por categoria, marca, modelo, geração e ano. Use só imagens próprias ou licenciadas (informe a origem). Sem imagem do modelo, o site usa a imagem genérica da categoria."
          filters={[{ key: 'category_id', label: 'Categoria', options: catOpts }, { key: 'brand_id', label: 'Marca', options: brandOpts }]}
          defaults={{ active: true }}
          fields={[{ key: 'brand_id', label: 'Marca', type: 'select', options: brandOpts, required: true }, { key: 'category_id', label: 'Categoria', type: 'select', options: catOpts, required: true },
            { key: 'name', label: 'Modelo', type: 'text', required: true }, { key: 'generation', label: 'Geração (opcional)', type: 'text', hint: 'Ex.: 2ª geração. Cadastre uma linha por geração quando a imagem mudar.' }, { key: 'year_from', label: 'Ano inicial', type: 'number' }, { key: 'year_to', label: 'Ano final', type: 'number' },
            { key: 'active', label: 'Ativo', type: 'bool' }, { key: 'image_url', label: 'Imagem do veículo (lateral, fundo transparente)', type: 'image', bucket: 'catalog' },
            { key: 'image_credit', label: 'Origem/licença da imagem', type: 'text', hint: 'Ex.: fornecida pelo proprietário; banco de imagens licenciado.', full: true }]}
          cols={[
            { key: 'image_url', label: '', sortable: false, render: (r: any) => { const c = cats.find((x) => x.id === r.category_id); return <VehicleImage src={r.image_url ?? c?.generic_image_url} kind={normalizeKind(c?.kind)} alt={r.name} className="h-10 w-20" showTag={false} />; } },
            { key: 'name', label: 'Modelo', value: (r: any) => r.name },
            { key: 'generation', label: 'Geração / anos', value: (r: any) => [r.generation, r.year_from || r.year_to ? `${r.year_from ?? '…'}–${r.year_to ?? 'atual'}` : null].filter(Boolean).join(' · ') || '—' },
            { key: 'brand_id', label: 'Marca', value: (r: any) => brands.find((b) => b.id === r.brand_id)?.name ?? '' },
            { key: 'category_id', label: 'Categoria', value: (r: any) => cats.find((c) => c.id === r.category_id)?.name ?? '' },
            { key: 'img', label: 'Imagem', value: (r: any) => (r.image_url ? (r.image_credit ? 'Autorizada' : 'Sem origem') : 'Genérica da categoria'), render: (r: any) => r.image_url ? (r.image_credit ? <Badge tone="green">Autorizada</Badge> : <Badge tone="amber">Informe a origem</Badge>) : <Badge>Genérica da categoria</Badge> },
            { key: 'active', label: 'Status', value: (r: any) => (r.active ? 'Ativo' : 'Inativo') },
          ]} />
      )}
      {tab === 'brands' && (
        <CrudPage table="vehicle_brands" title="Marcas" order="name" editRoles={['owner', 'commercial']} searchKeys={['name']} defaults={{ active: true }}
          fields={[{ key: 'name', label: 'Marca', type: 'text', required: true }, { key: 'active', label: 'Ativa', type: 'bool' }, { key: 'logo_url', label: 'Logo (opcional)', type: 'image', bucket: 'catalog' }]}
          cols={[{ key: 'name', label: 'Marca' }, { key: 'active', label: 'Status', value: (r: any) => (r.active ? 'Ativa' : 'Inativa') }]} />
      )}
      {tab === 'categories' && (
        <CrudPage table="vehicle_categories" title="Categorias" editRoles={['owner']} defaults={{ active: true, pricing_mode: 'custom', kind: 'other', sort: 99 }}
          subtitle="Categorias em modo 'orçamento personalizado' não recebem preço automático. Para ativar preço automático, cadastre os preços em Preços e custos."
          fields={[{ key: 'name', label: 'Nome', type: 'text', required: true }, { key: 'slug', label: 'Identificador (sem espaços)', type: 'text', required: true },
            { key: 'kind', label: 'Tipo (silhueta)', type: 'select', options: KINDS, required: true },
            { key: 'pricing_mode', label: 'Precificação', type: 'select', options: [{ value: 'auto', label: 'Automática' }, { value: 'custom', label: 'Orçamento personalizado' }], required: true },
            { key: 'premium_enabled', label: 'Premium (guincho) disponível', type: 'bool' }, { key: 'active', label: 'Ativa', type: 'bool' }, { key: 'sort', label: 'Ordem', type: 'number' },
            { key: 'generic_image_url', label: 'Imagem genérica da categoria (opcional)', type: 'image', bucket: 'catalog' }]}
          beforeSave={(r) => (/^[a-z0-9-]+$/.test(r.slug ?? '') ? null : 'Identificador deve ter só letras minúsculas, números e hífen')}
          cols={[{ key: 'name', label: 'Categoria' }, { key: 'pricing_mode', label: 'Precificação', value: (r: any) => (r.pricing_mode === 'auto' ? 'Automática' : 'Personalizada') },
            { key: 'premium_enabled', label: 'Premium', value: (r: any) => (r.premium_enabled ? 'Sim' : 'Não') }, { key: 'active', label: 'Status', value: (r: any) => (r.active ? 'Ativa' : 'Inativa') }]} />
      )}
    </div>
  );
}
