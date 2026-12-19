import { useEffect, useState } from 'react';
import { CalendarPlus, CheckCircle2 } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { Button, Field, Input, Modal, Select, Textarea, Segmented, useToast } from '@/components/ui';
import { DataTable, PageHeader, StatusBadge, fmtDate, statusText, type Col } from '../components';
import { useAdmin, useData, ROLE_LABEL } from '../ctx';
import { waMessage, waTo } from '../whats';

export default function Installations() {
  const { tenant, can } = useAdmin(); const toast = useToast();
  const [tab, setTab] = useState<'open' | 'done'>('open');
  const [members, setMembers] = useState<any[]>([]);
  const [sched, setSched] = useState<any>(null); const [done, setDone] = useState<{ inst: any; vehicles: any[] } | null>(null); const [busy, setBusy] = useState(false);
  const staff = can('owner', 'commercial', 'financial');
  const { data, loading, reload } = useData(() => {
    let q = supabase.from('installations').select(staff ? '*, quote:quotes(code,contact_name,company_name,whatsapp)' : '*').eq('tenant_id', tenant!.id);
    q = tab === 'open' ? q.in('status', ['to_schedule', 'scheduled']) : q.eq('status', 'done');
    return q.order('scheduled_date', { ascending: true, nullsFirst: true }).limit(2000);
  }, [tenant?.id, tab]);
  useEffect(() => { if (tenant) supabase.from('tenant_members').select('user_id,display_name,email,role').eq('tenant_id', tenant.id).eq('active', true).then((r) => setMembers(r.data ?? [])); }, [tenant?.id]);
  const memberName = (id: string | null) => { const m = members.find((x) => x.user_id === id); return m ? m.display_name || m.email : '—'; };
  const openDone = async (inst: any) => { const v = await supabase.from('vehicles').select('*').eq('quote_id', inst.quote_id).order('created_at'); setDone({ inst, vehicles: (v.data ?? []).map((x: any) => ({ ...x, imei: x.equipment_imei ?? '', iccid: x.chip_iccid ?? '', line: x.chip_line ?? '' })) }); };
  const saveSched = async () => {
    if (!sched.date) return toast('error', 'Informe a data');
    setBusy(true);
    const r = await supabase.rpc('staff_schedule_installation', { p_quote: sched.quote_id, p_date: sched.date, p_time: sched.time || null, p_installer: sched.installer || null, p_address: sched.address || null, p_notes: sched.notes || null });
    setBusy(false); if (r.error) return toast('error', r.error.message);
    toast('success', 'Instalação agendada');
    if (sched.quote?.whatsapp) window.open(waTo(sched.quote.whatsapp, waMessage('schedule', sched.quote, tenant!.name, null, { date: fmtDate(sched.date), time: sched.time })), '_blank', 'noopener');
    setSched(null); reload();
  };
  const saveDone = async () => {
    setBusy(true);
    const r = await supabase.rpc('staff_complete_installation', { p_quote: done!.inst.quote_id, p_vehicles: done!.vehicles.map((v) => ({ id: v.id, imei: v.imei.trim(), iccid: v.iccid.trim() || null, line: v.line.trim() || null })), p_notes: null });
    setBusy(false); if (r.error) return toast('error', r.error.message);
    toast('success', 'Instalação concluída. Cliente ativado e vencimentos gerados.'); setDone(null); reload();
  };
  const cols: Col<any>[] = [
    { key: 'scheduled_date', label: 'Data', value: (r) => r.scheduled_date ?? '', render: (r) => (r.scheduled_date ? `${fmtDate(r.scheduled_date)} ${r.scheduled_time ?? ''}` : 'A agendar') },
    ...(staff ? [{ key: 'client', label: 'Cliente', value: (r: any) => r.quote?.company_name || r.quote?.contact_name || '' }, { key: 'code', label: 'Proposta', value: (r: any) => r.quote?.code ?? '' }] : []),
    { key: 'address', label: 'Endereço', value: (r) => r.address ?? '' },
    { key: 'installer_user_id', label: 'Instalador', value: (r) => memberName(r.installer_user_id) },
    { key: 'status', label: 'Status', value: (r) => statusText('installation_status', r.status), render: (r) => <StatusBadge group="installation_status" value={r.status} /> },
    { key: 'act', label: '', sortable: false, render: (r) => r.status !== 'done' && (
      <div className="flex justify-end gap-1" onClick={(e) => e.stopPropagation()}>
        {can('owner', 'commercial') && <Button size="sm" variant="dark" onClick={() => setSched({ quote_id: r.quote_id, quote: r.quote, date: r.scheduled_date ?? '', time: r.scheduled_time ?? '', installer: r.installer_user_id ?? '', address: r.address ?? '', notes: r.notes ?? '' })} icon={<CalendarPlus className="size-4" />}>Agendar</Button>}
        {r.status === 'scheduled' && <Button size="sm" variant="success" onClick={() => openDone(r)} icon={<CheckCircle2 className="size-4" />}>Concluir</Button>}
      </div>) },
  ];
  return (
    <div>
      <PageHeader title="Instalações" subtitle="Liberadas após aprovação do pagamento. O cliente é ativado somente com a instalação confirmada." />
      <Segmented className="mb-4" value={tab} onChange={setTab} options={[{ value: 'open', label: 'Agenda' }, { value: 'done', label: 'Concluídas' }]} />
      <DataTable rows={data as any[]} loading={loading} cols={cols} exportName="instalacoes" searchKeys={['address', 'quote.code', 'quote.contact_name', 'quote.company_name']} empty="Nenhuma instalação." />
      <Modal open={!!sched} onClose={() => setSched(null)} title="Agendar instalação" footer={<><Button variant="ghost" onClick={() => setSched(null)}>Cancelar</Button><Button loading={busy} onClick={saveSched}>Salvar agendamento</Button></>}>
        {sched && <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Data"><Input type="date" value={sched.date} onChange={(e) => setSched({ ...sched, date: e.target.value })} /></Field>
          <Field label="Horário"><Input type="time" value={sched.time} onChange={(e) => setSched({ ...sched, time: e.target.value })} /></Field>
          <Field label="Instalador" className="sm:col-span-2"><Select value={sched.installer} onChange={(e) => setSched({ ...sched, installer: e.target.value })}><option value="">—</option>{members.map((m) => <option key={m.user_id} value={m.user_id}>{m.display_name || m.email} ({ROLE_LABEL[m.role as keyof typeof ROLE_LABEL]})</option>)}</Select></Field>
          <Field label="Endereço" className="sm:col-span-2"><Input value={sched.address} onChange={(e) => setSched({ ...sched, address: e.target.value })} /></Field>
          <Field label="Observações" className="sm:col-span-2"><Textarea value={sched.notes} onChange={(e) => setSched({ ...sched, notes: e.target.value })} /></Field>
        </div>}
      </Modal>
      <Modal open={!!done} onClose={() => setDone(null)} title="Concluir instalação" wide footer={<><Button variant="ghost" onClick={() => setDone(null)}>Cancelar</Button><Button variant="success" loading={busy} onClick={saveDone}>Confirmar instalação</Button></>}>
        {done && <div className="space-y-3">{done.vehicles.map((v, i) => (
          <div key={v.id} className="rounded-xl bg-ink-850 p-3">
            <p className="mb-2 text-sm font-medium">{[v.brand_name, v.model_name].filter(Boolean).join(' ')} {v.year ?? ''} · <span className="font-mono">{v.plate}</span></p>
            <div className="grid gap-2 sm:grid-cols-3">
              <Input placeholder="IMEI / nº do equipamento *" value={v.imei} onChange={(e) => setDone({ ...done, vehicles: done.vehicles.map((x, j) => (j === i ? { ...x, imei: e.target.value } : x)) })} />
              <Input placeholder="ICCID do chip" value={v.iccid} onChange={(e) => setDone({ ...done, vehicles: done.vehicles.map((x, j) => (j === i ? { ...x, iccid: e.target.value } : x)) })} />
              <Input placeholder="Linha do chip" value={v.line} onChange={(e) => setDone({ ...done, vehicles: done.vehicles.map((x, j) => (j === i ? { ...x, line: e.target.value } : x)) })} />
            </div>
          </div>))}</div>}
      </Modal>
    </div>
  );
}
