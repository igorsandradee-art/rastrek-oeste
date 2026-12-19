import { useNavigate } from 'react-router-dom';
import { supabase } from '@/lib/supabase';
import { DataTable, PageHeader, StatusBadge, fmtDate, statusText, type Col } from '../components';
import { useAdmin, useData } from '../ctx';

export default function Vehicles() {
  const { tenant, can } = useAdmin(); const nav = useNavigate();
  const { data, loading } = useData(() => supabase.from('vehicles').select('*, customer:customers(name), quote:quotes(code)').eq('tenant_id', tenant!.id).order('created_at', { ascending: false }).limit(5000), [tenant?.id]);
  const cols: Col<any>[] = [
    { key: 'plate', label: 'Placa', render: (r) => <span className="font-mono font-semibold">{r.plate ?? '—'}</span> },
    { key: 'model', label: 'Veículo', value: (r) => `${[r.brand_name, r.model_name].filter(Boolean).join(' ')} ${r.year ?? ''}` },
    { key: 'category_name', label: 'Categoria' }, { key: 'tier', label: 'Plano', value: (r) => r.tier ?? '' },
    { key: 'customer', label: 'Cliente', value: (r) => r.customer?.name ?? '' },
    { key: 'equipment_imei', label: 'Equipamento', value: (r) => r.equipment_imei ?? '' }, { key: 'chip_iccid', label: 'Chip', value: (r) => r.chip_iccid ?? '' },
    { key: 'installed_at', label: 'Instalado', value: (r) => fmtDate(r.installed_at) },
    { key: 'status', label: 'Status', value: (r) => statusText('vehicle_status', r.status), render: (r) => <StatusBadge group="vehicle_status" value={r.status} /> },
  ];
  return (
    <div>
      <PageHeader title="Veículos" subtitle="Veículos contratados, equipamentos e chips." />
      <DataTable rows={data} loading={loading} cols={cols} exportName="veiculos" searchKeys={['plate', 'brand_name', 'model_name', 'customer.name', 'equipment_imei', 'chip_iccid']}
        onRow={can('owner', 'commercial', 'financial') ? (r) => r.quote_id && nav(`/admin/orcamentos/${r.quote_id}`) : undefined}
        filters={[{ key: 'status', label: 'Status', options: [{ value: 'pending_install', label: 'Aguardando instalação' }, { value: 'active', label: 'Ativo' }, { value: 'inactive', label: 'Inativo' }] }]} />
    </div>
  );
}
