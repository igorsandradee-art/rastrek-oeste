import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Upload, ExternalLink } from 'lucide-react';
import { Button } from '@/components/ui';
import { VehicleSheet, FleetImport } from './Operations';
import { supabase } from '@/lib/supabase';
import { DataTable, PageHeader, StatusBadge, fmtDate, statusText, type Col } from '../components';
import { useAdmin, useData } from '../ctx';

export default function Vehicles() {
  const { tenant, can } = useAdmin(); const nav = useNavigate();
  const [sheet, setSheet] = useState<any | null>(null); const [imp, setImp] = useState(false);
  const { data, loading, reload } = useData(() => supabase.from('vehicles').select('*, customer:customers(name), quote:quotes(code)').eq('tenant_id', tenant!.id).order('created_at', { ascending: false }).limit(5000), [tenant?.id]);
  const cols: Col<any>[] = [
    { key: 'plate', label: 'Placa', render: (r) => <span className="font-mono font-semibold">{r.plate ?? '—'}</span> },
    { key: 'model', label: 'Veículo', value: (r) => `${[r.brand_name, r.model_name].filter(Boolean).join(' ')} ${r.year ?? ''}` },
    { key: 'category_name', label: 'Categoria' }, { key: 'tier', label: 'Plano', value: (r) => (r.tier === 'premium' ? 'Premium' : r.tier === 'essencial' ? 'Essencial' : 'A definir') },
    { key: 'customer', label: 'Cliente', value: (r) => r.customer?.name ?? '' },
    { key: 'equipment_imei', label: 'Equipamento', value: (r) => r.equipment_imei ?? '' }, { key: 'chip_iccid', label: 'Chip', value: (r) => r.chip_iccid ?? '' },
    { key: 'installed_at', label: 'Instalado', value: (r) => fmtDate(r.installed_at) },
    { key: 'branch', label: 'Filial', value: (r) => r.branch ?? '' },
    { key: 'status', label: 'Status', value: (r) => statusText('vehicle_status', r.status), render: (r) => <StatusBadge group="vehicle_status" value={r.status} /> },
    { key: 'q', label: '', sortable: false, render: (r) => r.quote_id && can('owner', 'commercial', 'financial') ? <button className="rounded-lg p-2 text-ink-300 hover:text-white" aria-label="Abrir proposta" onClick={(e) => { e.stopPropagation(); nav(`/admin/orcamentos/${r.quote_id}`); }}><ExternalLink className="size-4" /></button> : null },
  ];
  return (
    <div>
      <PageHeader title="Veículos" subtitle="Ficha individual, equipamentos, chips, alertas e documentos. Frotas grandes: importação por planilha."
        actions={can('owner', 'commercial') && <Button icon={<Upload className="size-4" />} onClick={() => setImp(true)}>Importar frota</Button>} />
      <DataTable rows={data} loading={loading} cols={cols} exportName="veiculos" searchKeys={['plate', 'brand_name', 'model_name', 'customer.name', 'equipment_imei', 'chip_iccid', 'nickname', 'branch', 'chassis']}
        onRow={(r) => setSheet(r)}
        filters={[{ key: 'status', label: 'Status', options: [{ value: 'pending_data', label: 'Aguardando cadastro' }, { value: 'pending_install', label: 'Aguardando instalação' }, { value: 'active', label: 'Ativo' }, { value: 'inactive', label: 'Inativo' }] }]} />
      {sheet && <VehicleSheet v={sheet} onClose={() => setSheet(null)} onSaved={() => { setSheet(null); reload(); }} />}
      {imp && <FleetImport onClose={() => setImp(false)} onDone={() => { setImp(false); reload(); }} />}
    </div>
  );
}
