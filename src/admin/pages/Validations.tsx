import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { CheckCircle2, XCircle, Clock } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { Button, Badge, Modal, Textarea, Segmented, useToast } from '@/components/ui';
import { fmtPhone } from '@/shared/validators';
import { DataTable, PageHeader, StatusBadge, fmtDate, type Col } from '../components';
import { useAdmin, useData } from '../ctx';
import { waMessage, waTo } from '../whats';

export default function Validations() {
  const { tenant } = useAdmin(); const toast = useToast(); const nav = useNavigate();
  const [tab, setTab] = useState<'pending' | 'all'>('pending');
  const [dec, setDec] = useState<{ row: any; approve: boolean } | null>(null); const [notes, setNotes] = useState(''); const [busy, setBusy] = useState(false);
  const { data, loading, reload } = useData(() => {
    let q = supabase.from('partner_validations').select('*, quote:quotes(id,code,contact_name,company_name,whatsapp,city,partner_offer_label,channel,selected_tier,monthly_total_cents)').eq('tenant_id', tenant!.id);
    if (tab === 'pending') q = q.eq('status', 'pending');
    return q.order('due_at', { ascending: true }).limit(1000);
  }, [tenant?.id, tab]);
  const decide = async () => {
    setBusy(true);
    const r = await supabase.rpc('staff_decide_partner_validation', { p_id: dec!.row.id, p_approve: dec!.approve, p_notes: notes || null });
    setBusy(false);
    if (r.error) return toast('error', r.error.message);
    toast('success', 'Decisão registrada no histórico.');
    window.open(waTo(dec!.row.quote.whatsapp, waMessage(dec!.approve ? 'partner_ok' : 'partner_no', dec!.row.quote, tenant!.name)), '_blank', 'noopener');
    setDec(null); setNotes(''); reload();
  };
  const cols: Col<any>[] = [
    { key: 'due_at', label: 'Prazo', value: (r) => r.due_at, render: (r) => <span className="flex items-center gap-1.5">{r.status === 'pending' && new Date(r.due_at) < new Date() ? <Badge tone="red"><Clock className="size-3" /> Vencido</Badge> : null}{fmtDate(r.due_at, true)}</span> },
    { key: 'code', label: 'Proposta', value: (r) => r.quote?.code, render: (r) => <span className="font-mono text-xs">{r.quote?.code}</span> },
    { key: 'name', label: 'Cliente', value: (r) => r.quote?.company_name || r.quote?.contact_name, render: (r) => <div><p className="font-medium">{r.quote?.company_name || r.quote?.contact_name}</p><p className="text-xs text-ink-400">{fmtPhone(r.quote?.whatsapp)} · {r.quote?.city}</p></div> },
    { key: 'partner_slug', label: 'Parceiro', value: (r) => `${r.partner_slug.toUpperCase()}${r.offer_label ? ` · ${r.offer_label}` : ''}` },
    { key: 'status', label: 'Status', value: (r) => r.status, render: (r) => <StatusBadge group="validation" value={r.status} /> },
    { key: 'act', label: '', sortable: false, render: (r) => r.status === 'pending' ? (
      <div className="flex justify-end gap-1" onClick={(e) => e.stopPropagation()}>
        <Button size="sm" variant="success" onClick={() => setDec({ row: r, approve: true })} icon={<CheckCircle2 className="size-4" />}>Aprovar</Button>
        <Button size="sm" variant="danger" onClick={() => setDec({ row: r, approve: false })} icon={<XCircle className="size-4" />}>Reprovar</Button>
      </div>) : <span className="text-xs text-ink-400">{fmtDate(r.decided_at, true)} {r.decision_notes}</span> },
  ];
  return (
    <div>
      <PageHeader title="Validações de parceiros" subtitle="Confirme o vínculo do cliente com XGS/Marte Track (consulta externa) antes de liberar o desconto." />
      <Segmented className="mb-4" value={tab} onChange={setTab} options={[{ value: 'pending', label: 'Pendentes' }, { value: 'all', label: 'Histórico' }]} />
      <DataTable rows={data} loading={loading} cols={cols} onRow={(r) => nav(`/admin/orcamentos/${r.quote_id}`)} searchKeys={['quote.code', 'quote.contact_name', 'quote.company_name', 'quote.whatsapp']} exportName="validacoes" empty="Nenhuma validação pendente 🎉" />
      <Modal open={!!dec} onClose={() => setDec(null)} title={dec?.approve ? 'Aprovar vínculo' : 'Reprovar vínculo'}
        footer={<><Button variant="ghost" onClick={() => setDec(null)}>Cancelar</Button><Button variant={dec?.approve ? 'success' : 'danger'} loading={busy} onClick={decide}>Confirmar e avisar no WhatsApp</Button></>}>
        <p className="mb-3 text-sm text-ink-300">{dec?.row.quote?.company_name || dec?.row.quote?.contact_name} — {dec?.row.partner_slug.toUpperCase()} {dec?.row.offer_label}</p>
        <Textarea value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Como o vínculo foi verificado (registro no histórico)" />
      </Modal>
    </div>
  );
}
