import { useEffect, useState } from 'react';
import { supabase } from '@/lib/supabase';
import { Segmented, Notice } from '@/components/ui';
import { CrudPage, moneyCell } from '../components';
import { useAdmin } from '../ctx';

export default function Partners() {
  const { tenant } = useAdmin();
  const [tab, setTab] = useState<'partners' | 'offers'>('partners');
  const [partners, setPartners] = useState<any[]>([]);
  useEffect(() => { if (tenant) supabase.from('partners').select('id,name').eq('tenant_id', tenant.id).then((r) => setPartners(r.data ?? [])); }, [tenant?.id, tab]);
  const opts = partners.map((p) => ({ value: p.id, label: p.name }));
  return (
    <div>
      <Segmented className="mb-6" value={tab} onChange={setTab} options={[{ value: 'partners', label: 'Parceiros' }, { value: 'offers', label: 'Planos dos parceiros' }]} />
      <Notice className="mb-6" tone="info">Os preços dos parceiros são de uso interno e nunca aparecem no simulador público (apenas o nome/velocidade do plano). Descontos são aplicados somente no rastreamento.</Notice>
      {tab === 'partners' ? (
        <CrudPage table="partners" title="Parceiros" order="name" defaults={{ active: true, validation_required: true }}
          fields={[{ key: 'name', label: 'Nome', type: 'text', required: true }, { key: 'slug', label: 'Identificador', type: 'text', required: true, hint: 'xgs, marte…' },
            { key: 'channel', label: 'Canal de preço', type: 'select', options: [{ value: 'xgs', label: 'XGS' }, { value: 'marte', label: 'Marte' }] },
            { key: 'website', label: 'Site', type: 'text' }, { key: 'description', label: 'Descrição pública', type: 'textarea' },
            { key: 'validation_required', label: 'Exige validação manual', type: 'bool' }, { key: 'active', label: 'Ativo', type: 'bool' }, { key: 'logo_url', label: 'Logo oficial', type: 'image', bucket: 'branding' }]}
          cols={[{ key: 'name', label: 'Parceiro' }, { key: 'website', label: 'Site' }, { key: 'active', label: 'Status', value: (r: any) => (r.active ? 'Ativo' : 'Inativo') }]} />
      ) : (
        <CrudPage table="partner_offers" title="Planos dos parceiros" defaults={{ active: true, sort: 10 }} filters={[{ key: 'partner_id', label: 'Parceiro', options: opts }]}
          fields={[{ key: 'partner_id', label: 'Parceiro', type: 'select', options: opts, required: true }, { key: 'name', label: 'Plano (exibido)', type: 'text', required: true },
            { key: 'price_cents', label: 'Preço do parceiro (interno)', type: 'money', nullable: true }, { key: 'sort', label: 'Ordem', type: 'number' }, { key: 'active', label: 'Ativo', type: 'bool' }]}
          cols={[{ key: 'partner_id', label: 'Parceiro', value: (r: any) => partners.find((p) => p.id === r.partner_id)?.name ?? '' }, { key: 'name', label: 'Plano' }, { key: 'price_cents', label: 'Preço (interno)', render: moneyCell('price_cents'), value: (r: any) => r.price_cents }]} />
      )}
    </div>
  );
}
