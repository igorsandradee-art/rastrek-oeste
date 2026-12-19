import { useNavigate } from 'react-router-dom';
import { supabase } from '@/lib/supabase';
import { fmtBRL } from '@/shared/money';
import { fmtPhone } from '@/shared/validators';
import { DataTable, PageHeader, StatusBadge, STATUS, fmtDate, statusText, type Col } from '../components';
import { useAdmin, useData } from '../ctx';

const opts = (g: keyof typeof STATUS) => Object.entries(STATUS[g]).map(([value, [label]]) => ({ value, label }));
export default function Quotes() {
  const { tenant } = useAdmin(); const nav = useNavigate();
  const { data, loading } = useData(() => supabase.from('quotes').select('id,code,created_at,customer_type,contact_name,company_name,whatsapp,city,partner_link,term_months,selected_tier,monthly_total_cents,quote_status,pipeline_stage,partner_status,contract_status,payment_status,installation_status,ref_code,is_manual').eq('tenant_id', tenant!.id).order('created_at', { ascending: false }).limit(2000), [tenant?.id]);
  const cols: Col<any>[] = [
    { key: 'code', label: 'Código', render: (r) => <span className="font-mono text-xs">{r.code}</span> },
    { key: 'created_at', label: 'Data', value: (r) => fmtDate(r.created_at, true) },
    { key: 'name', label: 'Cliente', value: (r) => r.company_name || r.contact_name, render: (r) => <div><p className="font-medium">{r.company_name || r.contact_name}</p><p className="text-xs text-ink-400">{fmtPhone(r.whatsapp)} · {r.city}</p></div> },
    { key: 'customer_type', label: 'Tipo', value: (r) => ({ pf: 'PF', pj: 'Empresa', frota: 'Frota' } as any)[r.customer_type] },
    { key: 'partner_link', label: 'Parceria', value: (r) => ({ none: '—', xgs: 'XGS', marte: 'Marte', combo: 'Combo' } as any)[r.partner_link] },
    { key: 'monthly_total_cents', label: 'Mensal', value: (r) => r.monthly_total_cents ?? 0, render: (r) => (r.monthly_total_cents ? fmtBRL(r.monthly_total_cents) : '—') },
    { key: 'pipeline_stage', label: 'Etapa', value: (r) => statusText('pipeline_stage', r.pipeline_stage), render: (r) => <StatusBadge group="pipeline_stage" value={r.pipeline_stage} /> },
    { key: 'payment_status', label: 'Pagamento', value: (r) => statusText('payment_status', r.payment_status), render: (r) => <StatusBadge group="payment_status" value={r.payment_status} /> },
    { key: 'ref_code', label: 'Origem', value: (r) => r.ref_code ?? (r.is_manual ? 'manual' : 'direto') },
  ];
  return (
    <div>
      <PageHeader title="Orçamentos" subtitle="Todos os orçamentos gerados, inclusive não contratados." />
      <DataTable rows={data} loading={loading} cols={cols} onRow={(r) => nav(`/admin/orcamentos/${r.id}`)} exportName="orcamentos" searchKeys={['code', 'contact_name', 'company_name', 'whatsapp', 'city']}
        filters={[{ key: 'pipeline_stage', label: 'Etapa', options: opts('pipeline_stage') }, { key: 'quote_status', label: 'Status', options: opts('quote_status') },
          { key: 'payment_status', label: 'Pagamento', options: opts('payment_status') }, { key: 'customer_type', label: 'Tipo', options: [{ value: 'pf', label: 'PF' }, { value: 'pj', label: 'Empresa' }, { value: 'frota', label: 'Frota' }] }]} />
    </div>
  );
}
