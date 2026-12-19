import { useState } from 'react';
import { supabase } from '@/lib/supabase';
import { Segmented, Field, Input } from '@/components/ui';
import { fmtBRL } from '@/shared/money';
import { fmtDoc, fmtPhone } from '@/shared/validators';
import { DataTable, PageHeader, fmtDate, statusText, type Col } from '../components';
import { useAdmin, useData } from '../ctx';

type Ds = 'quotes' | 'payments' | 'installations' | 'customers' | 'audit';
export default function Reports() {
  const { tenant, can } = useAdmin();
  const [ds, setDs] = useState<Ds>('quotes');
  const [from, setFrom] = useState(new Date(Date.now() - 30 * 86400000).toISOString().slice(0, 10));
  const [to, setTo] = useState(new Date().toISOString().slice(0, 10));
  const end = new Date(to + 'T23:59:59').toISOString(), start = new Date(from + 'T00:00:00').toISOString();
  const { data, loading } = useData(() => {
    const t = tenant!.id;
    if (ds === 'quotes') return supabase.from('quotes').select('*').eq('tenant_id', t).gte('created_at', start).lte('created_at', end).order('created_at').limit(10000);
    if (ds === 'payments') return supabase.from('payments').select('*, quote:quotes(code,contact_name,company_name)').eq('tenant_id', t).gte('created_at', start).lte('created_at', end).order('created_at').limit(20000);
    if (ds === 'installations') return supabase.from('installations').select('*, quote:quotes(code,contact_name,company_name)').eq('tenant_id', t).gte('created_at', start).lte('created_at', end).limit(10000);
    if (ds === 'customers') return supabase.from('customers').select('*').eq('tenant_id', t).gte('created_at', start).lte('created_at', end).limit(10000);
    return supabase.from('audit_log').select('*').eq('tenant_id', t).gte('created_at', start).lte('created_at', end).order('created_at', { ascending: false }).limit(5000);
  }, [tenant?.id, ds, from, to]);
  const cols: Record<Ds, Col<any>[]> = {
    quotes: [{ key: 'code', label: 'Código' }, { key: 'created_at', label: 'Data', value: (r) => fmtDate(r.created_at, true) }, { key: 'name', label: 'Cliente', value: (r) => r.company_name || r.contact_name },
      { key: 'whatsapp', label: 'WhatsApp', value: (r) => fmtPhone(r.whatsapp) }, { key: 'city', label: 'Cidade' }, { key: 'customer_type', label: 'Tipo' }, { key: 'partner_link', label: 'Parceria' },
      { key: 'term_months', label: 'Prazo' }, { key: 'selected_tier', label: 'Plano', value: (r) => r.selected_tier ?? '' }, { key: 'adhesion_total_cents', label: 'Adesão', value: (r) => (r.adhesion_total_cents ?? 0) / 100, render: (r) => fmtBRL(r.adhesion_total_cents) },
      { key: 'monthly_total_cents', label: 'Mensal', value: (r) => (r.monthly_total_cents ?? 0) / 100, render: (r) => fmtBRL(r.monthly_total_cents) }, { key: 'pipeline_stage', label: 'Etapa', value: (r) => statusText('pipeline_stage', r.pipeline_stage) },
      { key: 'ref_code', label: 'Origem', value: (r) => r.ref_code ?? '' }],
    payments: [{ key: 'code', label: 'Proposta', value: (r) => r.quote?.code }, { key: 'name', label: 'Cliente', value: (r) => r.quote?.company_name || r.quote?.contact_name }, { key: 'kind', label: 'Tipo', value: (r) => (r.kind === 'adhesion' ? 'Adesão' : `Mensalidade ${r.installment}`) },
      { key: 'due_date', label: 'Vencimento', value: (r) => fmtDate(r.due_date) }, { key: 'amount_cents', label: 'Valor', value: (r) => r.amount_cents / 100, render: (r) => fmtBRL(r.amount_cents) },
      { key: 'status', label: 'Status', value: (r) => statusText('payment_status', r.status) }, { key: 'approved_at', label: 'Confirmado em', value: (r) => fmtDate(r.approved_at, true) }],
    installations: [{ key: 'code', label: 'Proposta', value: (r) => r.quote?.code }, { key: 'name', label: 'Cliente', value: (r) => r.quote?.company_name || r.quote?.contact_name }, { key: 'scheduled_date', label: 'Data', value: (r) => fmtDate(r.scheduled_date) },
      { key: 'address', label: 'Endereço' }, { key: 'status', label: 'Status', value: (r) => statusText('installation_status', r.status) }, { key: 'completed_at', label: 'Concluída', value: (r) => fmtDate(r.completed_at, true) }],
    customers: [{ key: 'name', label: 'Nome' }, { key: 'person_type', label: 'Tipo' }, { key: 'document', label: 'Documento', value: (r) => fmtDoc(r.document) }, { key: 'email', label: 'E-mail' }, { key: 'phone', label: 'Telefone', value: (r) => fmtPhone(r.phone) },
      { key: 'address_city', label: 'Cidade' }, { key: 'status', label: 'Status', value: (r) => statusText('client_status', r.status) }],
    audit: [{ key: 'created_at', label: 'Data', value: (r) => fmtDate(r.created_at, true) }, { key: 'table_name', label: 'Tabela' }, { key: 'action', label: 'Ação' }, { key: 'actor_user_id', label: 'Usuário', value: (r) => r.actor_user_id ?? 'sistema' }, { key: 'record_id', label: 'Registro' }],
  };
  const options = [{ value: 'quotes' as Ds, label: 'Orçamentos' }, { value: 'payments' as Ds, label: 'Pagamentos' }, { value: 'installations' as Ds, label: 'Instalações' }, { value: 'customers' as Ds, label: 'Clientes' }, ...(can('owner') ? [{ value: 'audit' as Ds, label: 'Auditoria' }] : [])];
  return (
    <div>
      <PageHeader title="Relatórios" subtitle="Filtre o período e exporte em CSV, Excel ou PDF." actions={<div className="flex gap-2"><Field><Input type="date" value={from} onChange={(e) => setFrom(e.target.value)} className="h-10" /></Field><Field><Input type="date" value={to} onChange={(e) => setTo(e.target.value)} className="h-10" /></Field></div>} />
      <Segmented className="mb-4" value={ds} onChange={setDs} options={options} />
      <DataTable key={ds} rows={data as any[]} loading={loading} cols={cols[ds]} exportName={`relatorio-${ds}`} searchKeys={['code', 'name', 'contact_name', 'company_name', 'table_name', 'quote.code']} />
    </div>
  );
}
