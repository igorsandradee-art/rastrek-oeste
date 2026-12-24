import { useEffect, useState } from 'react';
import { ExternalLink } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { Button, Checkbox, Modal, Segmented, Textarea, Notice, Badge, Spinner, useToast } from '@/components/ui';
import { fmtBRL } from '@/shared/money';
import { DataTable, PageHeader, StatusBadge, Stat, fmtDate, statusText, type Col } from '../components';
import { useAdmin, useData } from '../ctx';
import { waMessage, waTo } from '../whats';
import { BillingPanel } from './Operations';

type Tab = 'review' | 'awaiting' | 'monthly' | 'approved';
function Review({ pay, onClose, onDone }: { pay: any; onClose: () => void; onDone: () => void }) {
  const { can, tenant } = useAdmin(); const toast = useToast();
  const [proofs, setProofs] = useState<any[] | null>(null); const [bank, setBank] = useState(false); const [notes, setNotes] = useState(''); const [busy, setBusy] = useState<string | null>(null);
  useEffect(() => {
    supabase.from('payment_proofs').select('*').eq('payment_id', pay.id).order('created_at', { ascending: false }).then(async (r) => {
      const list = await Promise.all((r.data ?? []).map(async (p: any) => ({ ...p, url: (await supabase.storage.from('payment-proofs').createSignedUrl(p.storage_path, 300)).data?.signedUrl })));
      setProofs(list);
    });
  }, [pay.id]);
  const decide = async (d: 'in_review' | 'approved' | 'rejected') => {
    setBusy(d);
    const r = await supabase.rpc('staff_review_payment', { p_payment: pay.id, p_decision: d, p_bank_confirmed: bank, p_notes: notes || null });
    setBusy(null);
    if (r.error) return toast('error', r.error.message);
    toast('success', d === 'approved' ? 'Pagamento aprovado.' : d === 'rejected' ? 'Comprovante rejeitado.' : 'Marcado em conferência.');
    if (d !== 'in_review' && pay.quote?.whatsapp) window.open(waTo(pay.quote.whatsapp, waMessage(d === 'approved' ? 'payment_ok' : 'payment_no', pay.quote, tenant!.name, null, { reason: notes })), '_blank', 'noopener');
    onDone();
  };
  const canAct = can('owner', 'financial') && !['approved', 'waived', 'cancelled'].includes(pay.status);
  return (
    <Modal open onClose={onClose} title={`${pay.kind === 'adhesion' ? 'Adesão' : `Mensalidade ${pay.installment}`} — ${pay.quote?.code ?? ''}`} wide
      footer={canAct ? <>
        <Button variant="danger" className="mr-auto" loading={busy === 'rejected'} disabled={!notes.trim()} onClick={() => decide('rejected')}>Rejeitar</Button>
        {pay.status !== 'in_review' && <Button variant="dark" loading={busy === 'in_review'} onClick={() => decide('in_review')}>Em conferência</Button>}
        <Button variant="success" loading={busy === 'approved'} disabled={!bank} onClick={() => decide('approved')}>Aprovar pagamento</Button></> : undefined}>
      <div className="grid gap-6 md:grid-cols-[1fr_300px]">
        <div>
          {proofs == null ? <Spinner /> : proofs.length === 0 ? <Notice tone="info">Nenhum comprovante anexado{pay.kind === 'monthly' ? ' (mensalidades podem ser conferidas diretamente no extrato)' : ''}.</Notice> : proofs.map((p) => (
            <div key={p.id} className="mb-4 overflow-hidden rounded-xl border border-white/10">
              <div className="flex items-center justify-between bg-ink-850 px-3 py-2 text-xs text-ink-300"><span>{fmtDate(p.created_at, true)} · {(p.size_bytes / 1024).toFixed(0)} KB · {p.status}</span>{p.url && <a href={p.url} target="_blank" rel="noreferrer" className="flex items-center gap-1 text-gold-400">Abrir <ExternalLink className="size-3" /></a>}</div>
              {p.url && (p.mime === 'application/pdf' ? <iframe title="Comprovante" src={p.url} className="h-96 w-full bg-white" /> : <img src={p.url} alt="Comprovante" className="max-h-[480px] w-full bg-white object-contain" />)}
            </div>
          ))}
        </div>
        <div className="space-y-3 text-sm">
          <div className="rounded-xl bg-ink-850 p-4"><p className="text-ink-400">Valor esperado</p><p className="text-2xl font-bold text-gold-400">{fmtBRL(pay.amount_cents)}</p>
            {pay.txid && <p className="mt-1 text-xs text-ink-400">Identificador PIX: <span className="font-mono text-ink-200">{pay.txid}</span></p>}
            <p className="mt-1 text-xs text-ink-400">Cliente: {pay.quote?.company_name || pay.quote?.contact_name}</p>
            <p className="mt-2"><StatusBadge group="payment_status" value={pay.status} /></p></div>
          {canAct && <>
            <Notice tone="warn">O comprovante não confirma o pagamento. Verifique a entrada do valor exato no extrato da conta bancária antes de aprovar.</Notice>
            <Checkbox checked={bank} onChange={setBank}>Confirmei a entrada de <b>{fmtBRL(pay.amount_cents)}</b> na conta bancária.</Checkbox>
            <Textarea value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Observações / motivo da rejeição (obrigatório para rejeitar)" />
          </>}
          {pay.rejection_reason && <p className="text-xs text-red-300">Última rejeição: {pay.rejection_reason}</p>}
          <BillingPanel pay={pay} onSaved={onDone} />
        </div>
      </div>
    </Modal>
  );
}

export default function Payments() {
  const { tenant } = useAdmin();
  const [tab, setTab] = useState<Tab>('review'); const [sel, setSel] = useState<any>(null);
  const { data, loading, reload } = useData(() => {
    let q = supabase.from('payments').select('*, quote:quotes(id,code,contact_name,company_name,whatsapp,adhesion_total_cents)').eq('tenant_id', tenant!.id);
    if (tab === 'review') q = q.in('status', ['proof_received', 'in_review']);
    if (tab === 'awaiting') q = q.eq('kind', 'adhesion').in('status', ['awaiting', 'rejected']);
    if (tab === 'monthly') q = q.eq('kind', 'monthly').in('status', ['awaiting', 'proof_received', 'in_review', 'rejected']).lte('due_date', new Date(Date.now() + 45 * 86400000).toISOString().slice(0, 10));
    if (tab === 'approved') q = q.eq('status', 'approved');
    return q.order(tab === 'approved' ? 'approved_at' : 'due_date', { ascending: tab !== 'approved', nullsFirst: false }).limit(2000);
  }, [tenant?.id, tab]);
  const sums = useData(() => supabase.from('payments').select('amount_cents,status,kind,due_date').eq('tenant_id', tenant!.id).limit(10000), [tenant?.id, tab]);
  const all = (sums.data as any[]) ?? [];
  const received = all.filter((p) => p.status === 'approved').reduce((s, p) => s + Number(p.amount_cents), 0);
  const expected = all.filter((p) => ['awaiting', 'proof_received', 'in_review', 'rejected'].includes(p.status)).reduce((s, p) => s + Number(p.amount_cents), 0);
  const overdue = all.filter((p) => p.kind === 'monthly' && p.status === 'awaiting' && p.due_date && p.due_date < new Date().toISOString().slice(0, 10)).length;
  const cols: Col<any>[] = [
    { key: 'code', label: 'Proposta', value: (r) => r.quote?.code, render: (r) => <span className="font-mono text-xs">{r.quote?.code}</span> },
    { key: 'name', label: 'Cliente', value: (r) => r.quote?.company_name || r.quote?.contact_name },
    { key: 'kind', label: 'Tipo', value: (r) => (r.kind === 'adhesion' ? 'Adesão' : `Mensalidade ${r.installment}`) },
    { key: 'due_date', label: 'Vencimento', value: (r) => r.due_date ?? '', render: (r) => <span className="flex items-center gap-1.5">{fmtDate(r.due_date)}{r.status === 'awaiting' && r.due_date && r.due_date < new Date().toISOString().slice(0, 10) && <Badge tone="red">vencida</Badge>}</span> },
    { key: 'amount_cents', label: 'Valor', value: (r) => Number(r.amount_cents), render: (r) => fmtBRL(r.amount_cents) },
    { key: 'status', label: 'Status', value: (r) => statusText('payment_status', r.status), render: (r) => <StatusBadge group="payment_status" value={r.status} /> },
    ...(tab === 'approved' ? [{ key: 'approved_at', label: 'Aprovado', value: (r: any) => fmtDate(r.approved_at, true) }] : []),
  ];
  return (
    <div>
      <PageHeader title="Pagamentos" subtitle="PIX manual: aprove somente após confirmar a entrada real do valor na conta." />
      <div className="mb-6 grid gap-4 sm:grid-cols-3">
        <Stat label="Recebido (confirmado)" value={fmtBRL(received)} tone="green" /><Stat label="Previsto em aberto" value={fmtBRL(expected)} hint="adesões e mensalidades geradas" tone="gold" /><Stat label="Mensalidades vencidas" value={overdue} tone="amber" />
      </div>
      <Segmented className="mb-4" value={tab} onChange={setTab} options={[{ value: 'review', label: 'Conferir' }, { value: 'awaiting', label: 'Adesões em aberto' }, { value: 'monthly', label: 'Mensalidades' }, { value: 'approved', label: 'Aprovados' }]} />
      <DataTable rows={data as any[]} loading={loading} cols={cols} onRow={setSel} exportName="pagamentos" searchKeys={['quote.code', 'quote.contact_name', 'quote.company_name', 'txid']} empty="Nada por aqui." />
      {sel && <Review pay={sel} onClose={() => setSel(null)} onDone={() => { setSel(null); reload(); sums.reload(); }} />}
    </div>
  );
}
