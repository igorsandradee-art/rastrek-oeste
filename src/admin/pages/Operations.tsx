// Operação: tickets, estoque, e-mails, ficha do veículo, importação de frota, cobrança e ficha do cliente.
import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Plus, Upload, Download, Copy, Send, Paperclip, RefreshCw, FileSpreadsheet } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { api } from '@/lib/api';
import { Button, Field, Input, Modal, Select, Textarea, Switch, Notice, Badge, Spinner, Segmented, useToast } from '@/components/ui';
import { fmtBRL } from '@/shared/money';
import { isPlate, normalizePlate } from '@/shared/validators';
import { buildPixPayload, normalizePixKey } from '@/shared/pix';
import { DataTable, PageHeader, StatusBadge, Stat, fmtDate, statusText, type Col } from '../components';
import { useAdmin, useData, ROLE_LABEL } from '../ctx';
import { waTo } from '../whats';
import { parseSheet, validateFleet, FLEET_TEMPLATE, parseCSV, type FleetRow } from '../importSheet';

const signed = async (path?: string | null) => (path ? (await supabase.storage.from('ops-files').createSignedUrl(path, 300)).data?.signedUrl ?? null : null);
const download = (name: string, text: string, type = 'text/csv;charset=utf-8') => {
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob(['\uFEFF' + text], { type })); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
};
function useMembers() {
  const { tenant } = useAdmin(); const [m, setM] = useState<any[]>([]);
  useEffect(() => { if (tenant) supabase.from('tenant_members').select('user_id,display_name,email,role').eq('tenant_id', tenant.id).eq('active', true).then((r) => setM(r.data ?? [])); }, [tenant?.id]);
  return m;
}

// ================= TICKETS =================
const T_CAT = ['suporte', 'financeiro', 'instalacao', 'manutencao', 'comercial', 'cancelamento', 'outro'];
const T_PRI: Record<string, 'gray' | 'blue' | 'amber' | 'red'> = { baixa: 'gray', normal: 'blue', alta: 'amber', urgente: 'red' };
const T_ST: Record<string, string> = { aberto: 'Aberto', em_andamento: 'Em andamento', aguardando_cliente: 'Aguardando cliente', resolvido: 'Resolvido', fechado: 'Fechado' };
export function TicketsPage() {
  const { tenant, can } = useAdmin(); const toast = useToast(); const members = useMembers();
  const [edit, setEdit] = useState<any | null>(null); const [view, setView] = useState<any | null>(null); const [busy, setBusy] = useState(false);
  const { data, loading, reload } = useData(() => supabase.from('tickets').select('*, customer:customers(name), vehicle:vehicles(plate,nickname)').eq('tenant_id', tenant!.id).order('created_at', { ascending: false }).limit(3000), [tenant?.id]);
  const [customers, setCustomers] = useState<any[]>([]);
  useEffect(() => { if (tenant) supabase.from('customers').select('id,name').eq('tenant_id', tenant.id).order('name').limit(5000).then((r) => setCustomers(r.data ?? [])); }, [tenant?.id]);
  const name = (id: string | null) => { const m = members.find((x) => x.user_id === id); return m ? m.display_name || m.email : '—'; };
  const save = async () => {
    if (!edit.title || edit.title.trim().length < 3) return toast('error', 'Informe o assunto');
    setBusy(true);
    const row = { tenant_id: tenant!.id, title: edit.title.trim(), description: edit.description || null, category: edit.category, priority: edit.priority, status: edit.status,
      customer_id: edit.customer_id || null, assignee_user_id: edit.assignee_user_id || null, due_at: edit.due_at || null };
    const r = edit.id ? await supabase.from('tickets').update(row).eq('id', edit.id) : await supabase.from('tickets').insert(row);
    setBusy(false); if (r.error) return toast('error', r.error.message);
    toast('success', 'Ticket salvo'); setEdit(null); reload();
  };
  const overdue = (r: any) => r.due_at && !['resolvido', 'fechado'].includes(r.status) && new Date(r.due_at) < new Date();
  const cols: Col<any>[] = [
    { key: 'protocol', label: 'Protocolo', render: (r) => <span className="font-mono font-semibold">{r.protocol}</span> },
    { key: 'title', label: 'Assunto' }, { key: 'customer', label: 'Cliente', value: (r) => r.customer?.name ?? '' },
    { key: 'category', label: 'Categoria' },
    { key: 'priority', label: 'Prioridade', render: (r) => <Badge tone={T_PRI[r.priority]}>{r.priority}</Badge> },
    { key: 'assignee', label: 'Responsável', value: (r) => name(r.assignee_user_id) },
    { key: 'due_at', label: 'Prazo', render: (r) => <span className={overdue(r) ? 'font-semibold text-red-400' : ''}>{fmtDate(r.due_at, true)}</span>, value: (r) => r.due_at ?? '' },
    { key: 'status', label: 'Status', value: (r) => T_ST[r.status] },
  ];
  const open = (data ?? []).filter((t: any) => !['resolvido', 'fechado'].includes(t.status));
  return (
    <div>
      <PageHeader title="Tickets e protocolos" subtitle="Atendimentos vinculados a clientes e veículos, com prazo, responsável e histórico."
        actions={can('owner', 'commercial', 'financial') && <Button icon={<Plus className="size-4" />} onClick={() => setEdit({ category: 'suporte', priority: 'normal', status: 'aberto' })}>Novo ticket</Button>} />
      <div className="mb-6 grid gap-3 sm:grid-cols-3">
        <Stat label="Em aberto" value={open.length} /><Stat label="Urgentes" value={open.filter((t: any) => t.priority === 'urgente').length} tone="amber" /><Stat label="Prazo vencido" value={open.filter(overdue).length} tone="amber" />
      </div>
      <DataTable rows={data} loading={loading} cols={cols} exportName="tickets" searchKeys={['protocol', 'title', 'customer.name']} onRow={(r) => setView(r)}
        filters={[{ key: 'status', label: 'Status', options: Object.entries(T_ST).map(([value, label]) => ({ value, label })) }, { key: 'priority', label: 'Prioridade', options: Object.keys(T_PRI).map((v) => ({ value: v, label: v })) }]} />
      <Modal open={!!edit} onClose={() => setEdit(null)} title={edit?.id ? `Editar ${edit.protocol}` : 'Novo ticket'} wide footer={<><Button variant="ghost" onClick={() => setEdit(null)}>Cancelar</Button><Button loading={busy} onClick={save}>Salvar</Button></>}>
        {edit && <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Assunto" className="sm:col-span-2"><Input value={edit.title ?? ''} onChange={(e) => setEdit({ ...edit, title: e.target.value })} /></Field>
          <Field label="Cliente"><Select value={edit.customer_id ?? ''} onChange={(e) => setEdit({ ...edit, customer_id: e.target.value })}><option value="">—</option>{customers.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</Select></Field>
          <Field label="Categoria"><Select value={edit.category} onChange={(e) => setEdit({ ...edit, category: e.target.value })}>{T_CAT.map((c) => <option key={c}>{c}</option>)}</Select></Field>
          <Field label="Prioridade"><Select value={edit.priority} onChange={(e) => setEdit({ ...edit, priority: e.target.value })}>{Object.keys(T_PRI).map((c) => <option key={c}>{c}</option>)}</Select></Field>
          <Field label="Status"><Select value={edit.status} onChange={(e) => setEdit({ ...edit, status: e.target.value })}>{Object.entries(T_ST).map(([v, l]) => <option key={v} value={v}>{l}</option>)}</Select></Field>
          <Field label="Responsável"><Select value={edit.assignee_user_id ?? ''} onChange={(e) => setEdit({ ...edit, assignee_user_id: e.target.value })}><option value="">—</option>{members.map((m) => <option key={m.user_id} value={m.user_id}>{m.display_name || m.email} ({ROLE_LABEL[m.role as keyof typeof ROLE_LABEL]})</option>)}</Select></Field>
          <Field label="Prazo"><Input type="datetime-local" value={edit.due_at ? new Date(edit.due_at).toISOString().slice(0, 16) : ''} onChange={(e) => setEdit({ ...edit, due_at: e.target.value ? new Date(e.target.value).toISOString() : null })} /></Field>
          <Field label="Descrição" className="sm:col-span-2"><Textarea value={edit.description ?? ''} onChange={(e) => setEdit({ ...edit, description: e.target.value })} /></Field>
        </div>}
      </Modal>
      {view && <TicketView t={view} onClose={() => setView(null)} onEdit={() => { setEdit({ ...view }); setView(null); }} />}
    </div>
  );
}
function TicketView({ t, onClose, onEdit }: { t: any; onClose: () => void; onEdit: () => void }) {
  const { tenant } = useAdmin(); const toast = useToast();
  const [ev, setEv] = useState<any[] | null>(null); const [msg, setMsg] = useState(''); const [file, setFile] = useState<File | null>(null); const [busy, setBusy] = useState(false);
  const load = () => supabase.from('ticket_events').select('*').eq('ticket_id', t.id).order('created_at').then(async (r) => setEv(await Promise.all((r.data ?? []).map(async (e: any) => ({ ...e, url: await signed(e.attachment_path) })))));
  useEffect(() => { load(); }, [t.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const send = async () => {
    if (!msg.trim()) return;
    if (file && file.size > 10 * 1024 * 1024) return toast('error', 'Anexo deve ter até 10 MB');
    setBusy(true);
    let path: string | null = null;
    if (file) {
      path = `${tenant!.id}/tickets/${t.id}/${Date.now()}-${file.name.replace(/[^\w.-]/g, '_').slice(-60)}`;
      const up = await supabase.storage.from('ops-files').upload(path, file, { contentType: file.type });
      if (up.error) { setBusy(false); return toast('error', 'Anexo recusado (PDF, JPG, PNG ou WEBP até 10 MB)'); }
    }
    const r = await supabase.from('ticket_events').insert({ tenant_id: tenant!.id, ticket_id: t.id, message: msg.trim(), attachment_path: path });
    setBusy(false); if (r.error) return toast('error', r.error.message);
    setMsg(''); setFile(null); load();
  };
  return (
    <Modal open onClose={onClose} title={`${t.protocol} — ${t.title}`} wide footer={<Button variant="outline" onClick={onEdit}>Editar ticket</Button>}>
      <p className="text-sm text-ink-300">{t.description || 'Sem descrição.'}</p>
      <ol className="mt-4 space-y-2 border-l border-white/10 pl-4 text-sm">
        {ev == null ? <Spinner /> : ev.length === 0 ? <li className="text-ink-400">Sem histórico ainda.</li> : ev.map((e) => (
          <li key={e.id}><p className="text-xs text-ink-400">{fmtDate(e.created_at, true)}</p><p>{e.message}</p>{e.url && <a href={e.url} target="_blank" rel="noopener noreferrer" className="text-xs text-gold-300 underline">Abrir anexo</a>}</li>
        ))}
      </ol>
      <div className="mt-4 space-y-2">
        <Textarea value={msg} onChange={(e) => setMsg(e.target.value)} placeholder="Registrar andamento…" />
        <div className="flex flex-wrap items-center gap-2">
          <label className="inline-flex cursor-pointer items-center gap-2 rounded-xl border border-white/10 px-3 py-2 text-xs"><Paperclip className="size-4" />{file ? file.name : 'Anexar (até 10 MB)'}
            <input type="file" accept="application/pdf,image/jpeg,image/png,image/webp" className="sr-only" onChange={(e) => setFile(e.target.files?.[0] ?? null)} /></label>
          <Button size="sm" loading={busy} onClick={send}>Registrar</Button>
        </div>
      </div>
    </Modal>
  );
}

// ================= ESTOQUE =================
const S_ST: Record<string, string> = { in_stock: 'Em estoque', allocated: 'Reservado', installed: 'Instalado', defective: 'Defeito', returned: 'Devolvido' };
export function StockPage() {
  const { tenant, can } = useAdmin(); const toast = useToast();
  const [edit, setEdit] = useState<any | null>(null); const [imp, setImp] = useState<{ rows: any[]; errors: string[] } | null>(null); const [busy, setBusy] = useState(false);
  const { data, loading, reload } = useData(() => supabase.from('equipment_stock').select('*, vehicle:vehicles(plate,nickname)').eq('tenant_id', tenant!.id).order('created_at', { ascending: false }).limit(10000), [tenant?.id]);
  const count = (k: string, s: string) => (data ?? []).filter((x: any) => x.kind === k && x.status === s).length;
  const save = async () => {
    if (!edit.identifier || edit.identifier.trim().length < 4) return toast('error', 'Informe o IMEI/ICCID');
    setBusy(true);
    const row = { tenant_id: tenant!.id, kind: edit.kind, identifier: edit.identifier.trim(), model: edit.model || null, operator: edit.operator || null, company: edit.company || null, status: edit.status, notes: edit.notes || null };
    const r = edit.id ? await supabase.from('equipment_stock').update(row).eq('id', edit.id) : await supabase.from('equipment_stock').insert(row);
    setBusy(false); if (r.error) return toast('error', r.error.code === '23505' ? 'Identificador já cadastrado' : r.error.message);
    toast('success', 'Salvo'); setEdit(null); reload();
  };
  const readFile = async (f: File) => {
    try {
      const rows = /\.xlsx$/i.test(f.name) ? await parseSheet(f) : parseCSV(await f.text());
      const seen = new Set<string>(); const errors: string[] = []; const ok: any[] = [];
      rows.forEach((r, i) => {
        const kind = /chip|iccid/i.test(r.tipo ?? '') ? 'chip' : 'tracker'; const id = (r.identificador ?? r.imei ?? r.iccid ?? '').replace(/\s/g, '');
        if (id.length < 4) errors.push(`Linha ${i + 2}: identificador ausente`); else if (seen.has(kind + id)) errors.push(`Linha ${i + 2}: repetido`);
        else { seen.add(kind + id); ok.push({ tenant_id: tenant!.id, kind, identifier: id, model: r.modelo || null, operator: r.operadora || null, company: r.empresa || null }); }
      });
      setImp({ rows: ok, errors });
    } catch (e: any) { toast('error', e.message); }
  };
  const confirmImport = async () => {
    setBusy(true);
    for (let i = 0; i < imp!.rows.length; i += 500) {
      const r = await supabase.from('equipment_stock').upsert(imp!.rows.slice(i, i + 500), { onConflict: 'tenant_id,kind,identifier', ignoreDuplicates: true });
      if (r.error) { setBusy(false); return toast('error', r.error.message); }
    }
    setBusy(false); toast('success', `${imp!.rows.length} itens importados`); setImp(null); reload();
  };
  const cols: Col<any>[] = [
    { key: 'kind', label: 'Tipo', value: (r) => (r.kind === 'chip' ? 'Chip' : 'Rastreador') }, { key: 'identifier', label: 'IMEI / ICCID', render: (r) => <span className="font-mono">{r.identifier}</span> },
    { key: 'model', label: 'Modelo' }, { key: 'operator', label: 'Operadora' }, { key: 'company', label: 'Empresa do chip' },
    { key: 'status', label: 'Situação', value: (r) => S_ST[r.status] }, { key: 'vehicle', label: 'Veículo', value: (r) => r.vehicle?.plate ?? r.vehicle?.nickname ?? '' },
  ];
  return (
    <div>
      <PageHeader title="Estoque de equipamentos" subtitle="Rastreadores e chips: disponibilidade, instalação e defeitos."
        actions={can('owner', 'commercial') && <div className="flex flex-wrap gap-2">
          <Button variant="outline" icon={<Download className="size-4" />} onClick={() => download('modelo-estoque.csv', 'tipo;identificador;modelo;operadora;empresa\nrastreador;359000000000001;J16;;\nchip;8955000000000000001;;Vivo;Franquia Rastrek\n')}>Modelo</Button>
          <label className="inline-flex h-10 cursor-pointer items-center gap-2 rounded-xl border border-white/10 px-4 text-sm font-semibold hover:border-white/25"><Upload className="size-4" />Importar<input type="file" accept=".csv,.xlsx" className="sr-only" onChange={(e) => { const f = e.target.files?.[0]; if (f) readFile(f); e.target.value = ''; }} /></label>
          <Button icon={<Plus className="size-4" />} onClick={() => setEdit({ kind: 'tracker', status: 'in_stock' })}>Adicionar</Button></div>} />
      <div className="mb-6 grid gap-3 sm:grid-cols-4">
        <Stat label="Rastreadores disponíveis" value={count('tracker', 'in_stock')} tone="green" /><Stat label="Rastreadores instalados" value={count('tracker', 'installed')} />
        <Stat label="Chips disponíveis" value={count('chip', 'in_stock')} tone="green" /><Stat label="Com defeito" value={(data ?? []).filter((x: any) => x.status === 'defective').length} tone="amber" />
      </div>
      <DataTable rows={data} loading={loading} cols={cols} exportName="estoque" searchKeys={['identifier', 'model', 'operator', 'vehicle.plate']} onRow={can('owner', 'commercial', 'installer') ? (r) => setEdit({ ...r }) : undefined}
        filters={[{ key: 'kind', label: 'Tipo', options: [{ value: 'tracker', label: 'Rastreador' }, { value: 'chip', label: 'Chip' }] }, { key: 'status', label: 'Situação', options: Object.entries(S_ST).map(([value, label]) => ({ value, label })) }]} />
      <Modal open={!!edit} onClose={() => setEdit(null)} title={edit?.id ? 'Editar item' : 'Novo item'} footer={<><Button variant="ghost" onClick={() => setEdit(null)}>Cancelar</Button><Button loading={busy} onClick={save}>Salvar</Button></>}>
        {edit && <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Tipo"><Select value={edit.kind} onChange={(e) => setEdit({ ...edit, kind: e.target.value })}><option value="tracker">Rastreador</option><option value="chip">Chip</option></Select></Field>
          <Field label={edit.kind === 'chip' ? 'ICCID' : 'IMEI'}><Input value={edit.identifier ?? ''} onChange={(e) => setEdit({ ...edit, identifier: e.target.value })} /></Field>
          <Field label="Modelo"><Input value={edit.model ?? ''} onChange={(e) => setEdit({ ...edit, model: e.target.value })} /></Field>
          <Field label="Operadora"><Input value={edit.operator ?? ''} onChange={(e) => setEdit({ ...edit, operator: e.target.value })} /></Field>
          <Field label="Empresa do chip"><Input value={edit.company ?? ''} onChange={(e) => setEdit({ ...edit, company: e.target.value })} /></Field>
          <Field label="Situação"><Select value={edit.status} onChange={(e) => setEdit({ ...edit, status: e.target.value })}>{Object.entries(S_ST).map(([v, l]) => <option key={v} value={v}>{l}</option>)}</Select></Field>
          <Field label="Observações" className="sm:col-span-2"><Textarea value={edit.notes ?? ''} onChange={(e) => setEdit({ ...edit, notes: e.target.value })} /></Field>
        </div>}
      </Modal>
      <Modal open={!!imp} onClose={() => setImp(null)} title="Prévia da importação" footer={<><Button variant="ghost" onClick={() => setImp(null)}>Cancelar</Button><Button loading={busy} disabled={!imp?.rows.length} onClick={confirmImport}>Importar {imp?.rows.length ?? 0} itens</Button></>}>
        {imp && <>{imp.errors.length > 0 && <Notice tone="warn" title={`${imp.errors.length} linha(s) ignorada(s)`}>{imp.errors.slice(0, 8).join(' · ')}</Notice>}<p className="mt-3 text-sm text-ink-300">{imp.rows.length} itens válidos. Identificadores já cadastrados são mantidos.</p></>}
      </Modal>
    </div>
  );
}

// ================= E-MAILS =================
export function EmailsPage() {
  const { tenant, can } = useAdmin(); const toast = useToast(); const [busy, setBusy] = useState(false);
  const { data, loading, reload } = useData(() => supabase.from('email_outbox').select('*').eq('tenant_id', tenant!.id).order('created_at', { ascending: false }).limit(2000), [tenant?.id]);
  const send = async () => {
    setBusy(true);
    try { const r = await api<{ sent: number; failed: number; not_configured: number }>('admin/emails/send', { auth: true, body: { tenant_id: tenant!.id } }); toast(r.not_configured ? 'info' : 'success', r.not_configured ? 'Provedor de e-mail não configurado: os e-mails ficam registrados para reenvio.' : `${r.sent} enviados, ${r.failed} com falha`); }
    catch (e: any) { toast('error', e.message); } finally { setBusy(false); reload(); }
  };
  const ST: Record<string, ['gray' | 'green' | 'red' | 'amber' | 'blue', string]> = { queued: ['blue', 'Na fila'], sent: ['green', 'Enviado'], failed: ['red', 'Falhou'], not_configured: ['amber', 'Sem provedor'], cancelled: ['gray', 'Cancelado'] };
  const cols: Col<any>[] = [
    { key: 'created_at', label: 'Criado', value: (r) => fmtDate(r.created_at, true) }, { key: 'to_email', label: 'Para' }, { key: 'subject', label: 'Assunto' },
    { key: 'status', label: 'Situação', value: (r) => ST[r.status]?.[1] ?? r.status, render: (r) => <Badge tone={ST[r.status]?.[0] ?? 'gray'}>{ST[r.status]?.[1] ?? r.status}</Badge> },
    { key: 'attempts', label: 'Tentativas' }, { key: 'last_error', label: 'Último erro', value: (r) => r.last_error ?? '' },
  ];
  return (
    <div>
      <PageHeader title="E-mails ao cliente" subtitle="Fila de e-mails automáticos (pagamento aprovado/rejeitado). Falhas ficam registradas para reenvio."
        actions={can('owner') && <Button icon={<RefreshCw className="size-4" />} loading={busy} onClick={send}>Enviar / reenviar pendentes</Button>} />
      <Notice tone="info" className="mb-4">O envio só acontece quando um provedor de e-mail estiver configurado no servidor. Sem ele, avise o cliente pelo link seguro no WhatsApp (botões em Pagamentos e Orçamentos).</Notice>
      <DataTable rows={data} loading={loading} cols={cols} exportName="emails" searchKeys={['to_email', 'subject']} filters={[{ key: 'status', label: 'Situação', options: Object.entries(ST).map(([value, [, label]]) => ({ value, label })) }]} />
    </div>
  );
}

// ================= COBRANÇA (painel dentro de Pagamentos) =================
export function BillingPanel({ pay, onSaved }: { pay: any; onSaved: () => void }) {
  const { tenant, can } = useAdmin(); const toast = useToast();
  const [f, setF] = useState({ method: pay.method ?? 'pix', disputed: !!pay.disputed, dispute_reason: pay.dispute_reason ?? '', notes: pay.notes ?? '', due_date: pay.due_date ?? '' });
  const [busy, setBusy] = useState(false);
  if (!can('owner', 'financial')) return null;
  const save = async (extra: Record<string, unknown> = {}) => {
    setBusy(true);
    const r = await supabase.from('payments').update({ method: f.method, disputed: f.disputed, dispute_reason: f.disputed ? f.dispute_reason || null : null, notes: f.notes || null, due_date: f.due_date || null, ...extra }).eq('id', pay.id);
    setBusy(false); if (r.error) return toast('error', r.error.message); toast('success', 'Cobrança atualizada'); onSaved();
  };
  const sendCharge = async () => {
    const s = (await supabase.from('tenant_settings').select('pix_key,pix_key_type,pix_beneficiary,pix_city').eq('tenant_id', tenant!.id).single()).data as any;
    if (!pay.quote?.whatsapp) return toast('error', 'Cliente sem WhatsApp');
    let pix = '';
    if (s?.pix_key && f.method === 'pix') pix = buildPixPayload({ key: normalizePixKey(s.pix_key, s.pix_key_type), name: s.pix_beneficiary ?? tenant!.name, city: s.pix_city ?? 'BRASIL', amountCents: pay.amount_cents, txid: pay.txid ?? undefined });
    const text = `Olá, ${pay.quote.contact_name}! Lembrete da ${pay.kind === 'adhesion' ? 'adesão' : `mensalidade ${pay.installment}`} do rastreamento ${tenant!.name} (${pay.quote.code}): ${fmtBRL(pay.amount_cents)}${pay.due_date ? `, vencimento ${fmtDate(pay.due_date)}` : ''}.` +
      (pix ? `\n\nPIX copia e cola:\n${pix}` : '') + '\n\nApós pagar, envie o comprovante por aqui. Obrigado!';
    window.open(waTo(pay.quote.whatsapp, text), '_blank', 'noopener');
    await save({ sent_at: new Date().toISOString() });
  };
  return (
    <div className="space-y-3 rounded-xl border border-white/10 p-4 text-sm">
      <p className="font-semibold">Cobrança</p>
      <div className="grid grid-cols-2 gap-2">
        <Field label="Método"><Select value={f.method} onChange={(e) => setF({ ...f, method: e.target.value })}>{['pix', 'boleto', 'cartao', 'transferencia', 'dinheiro', 'outro'].map((m) => <option key={m}>{m}</option>)}</Select></Field>
        <Field label="Vencimento"><Input type="date" value={f.due_date?.slice(0, 10) ?? ''} onChange={(e) => setF({ ...f, due_date: e.target.value })} /></Field>
      </div>
      <Switch checked={f.disputed} onChange={(v) => setF({ ...f, disputed: v })} label="Em contestação" />
      {f.disputed && <Input value={f.dispute_reason} onChange={(e) => setF({ ...f, dispute_reason: e.target.value })} placeholder="Motivo da contestação" />}
      <Textarea value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} placeholder="Observações da cobrança" />
      {pay.sent_at && <p className="text-xs text-ink-400">Última cobrança enviada em {fmtDate(pay.sent_at, true)}</p>}
      <div className="flex flex-wrap gap-2"><Button size="sm" variant="outline" loading={busy} onClick={() => save()}>Salvar</Button>
        {!['approved', 'waived', 'cancelled'].includes(pay.status) && <Button size="sm" icon={<Send className="size-4" />} onClick={sendCharge}>Enviar cobrança (WhatsApp)</Button>}</div>
    </div>
  );
}

// ================= VEÍCULO: ficha técnica =================
const ALERTS: [string, string][] = [['panico', 'Pânico'], ['movimento', 'Movimento'], ['velocidade', 'Excesso de velocidade'], ['ignicao', 'Ignição'], ['bateria', 'Bateria'], ['desconexao', 'Desconexão'], ['cerca', 'Cerca virtual'], ['push', 'Notificação push'], ['som', 'Som']];
const DOC_LABEL: Record<string, string> = { foto: 'Foto', crlv: 'CRLV', licenciamento: 'Licenciamento', seguro: 'Seguro', comprovante: 'Comprovante' };
export function VehicleSheet({ v, onClose, onSaved }: { v: any; onClose: () => void; onSaved: () => void }) {
  const { can } = useAdmin(); const toast = useToast();
  const [f, setF] = useState<any>({ ...v, alerts: { ...(v.alerts ?? {}) } }); const [busy, setBusy] = useState(false); const [docs, setDocs] = useState<[string, string | null][]>([]);
  useEffect(() => { Promise.all(Object.entries(v.doc_paths ?? {}).map(async ([k, p]) => [k, await signed(p as string)] as [string, string | null])).then(setDocs); }, [v.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const edit = can('owner', 'commercial', 'installer');
  const num = (k: string) => (e: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, [k]: e.target.value === '' ? null : Number(e.target.value) });
  const txt = (k: string) => (e: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, [k]: e.target.value || null });
  const save = async () => {
    setBusy(true);
    const keys = ['nickname', 'branch', 'brand_name', 'model_name', 'year', 'color', 'chassis', 'engine', 'tracker_model', 'equipment_imei', 'chip_iccid', 'chip_line', 'chip_company', 'chip_operator', 'odometer_start', 'odometer_exit', 'fipe_code', 'fipe_value_cents', 'timezone', 'expected_kmpl', 'tolerance_pct', 'alerts', 'tech_notes'];
    const row: any = Object.fromEntries(keys.map((k) => [k, f[k] ?? null]));
    // Placa: a equipe pode informar (cliente cadastrado no balcão). Com placa/chassi, marca e modelo, o veículo passa a aguardar instalação.
    const plate = (f.plate ?? '').trim();
    if (plate && !isPlate(plate)) { setBusy(false); return toast('error', 'Placa inválida (ex.: ABC1D23)'); }
    row.plate = plate ? normalizePlate(plate) : v.plate ?? null;
    if (v.status === 'pending_data' && (row.plate || row.chassis) && row.brand_name && row.model_name) row.status = 'pending_install';
    const r = await supabase.from('vehicles').update(row).eq('id', v.id);
    setBusy(false); if (r.error) return toast('error', r.error.code === '23505' ? 'Placa, chassi ou IMEI já usado em outro veículo' : r.error.message);
    toast('success', 'Ficha salva'); onSaved();
  };
  const franchise = [`Placa: ${v.plate ?? '(sem placa)'}`, `Veículo: ${[f.brand_name, f.model_name, f.year].filter(Boolean).join(' ')}`, `Cor: ${f.color ?? ''}`, `Chassi: ${f.chassis ?? ''}`,
    `Cliente: ${v.customer?.name ?? ''}`, `IMEI: ${f.equipment_imei ?? ''}`, `Chip: ${f.chip_iccid ?? ''} (${f.chip_operator ?? ''} / ${f.chip_company ?? ''})`, `Linha: ${f.chip_line ?? ''}`,
    `Hodômetro inicial: ${f.odometer_start ?? ''}`, `Fuso: ${f.timezone ?? ''}`, `Alertas: ${ALERTS.filter(([k]) => f.alerts?.[k]).map(([, l]) => l).join(', ')}`].join('\n');
  return (
    <Modal open onClose={onClose} wide title={`Ficha do veículo — ${v.plate ?? v.nickname ?? 'sem placa'}`}
      footer={<><Button variant="outline" icon={<Copy className="size-4" />} className="mr-auto" onClick={() => { navigator.clipboard.writeText(franchise); toast('success', 'Dados copiados para o cadastro na plataforma Rastrek'); }}>Copiar para a plataforma</Button>
        {edit && <Button loading={busy} onClick={save}>Salvar ficha</Button>}</>}>
      <fieldset disabled={!edit} className="space-y-5">
        <div><p className="mb-2 text-sm font-semibold text-gold-300">Veículo</p><div className="grid gap-3 sm:grid-cols-4">
          <Field label="Placa"><Input value={f.plate ?? ''} disabled={!!v.plate && v.status !== 'pending_data'} onChange={(e) => setF({ ...f, plate: e.target.value.toUpperCase() })} /></Field>
          <Field label="Apelido"><Input value={f.nickname ?? ''} onChange={txt('nickname')} /></Field><Field label="Filial"><Input value={f.branch ?? ''} onChange={txt('branch')} /></Field>
          <Field label="Marca"><Input value={f.brand_name ?? ''} onChange={txt('brand_name')} /></Field><Field label="Modelo"><Input value={f.model_name ?? ''} onChange={txt('model_name')} /></Field>
          <Field label="Ano"><Input type="number" value={f.year ?? ''} onChange={num('year')} /></Field><Field label="Cor"><Input value={f.color ?? ''} onChange={txt('color')} /></Field>
          <Field label="Chassi"><Input value={f.chassis ?? ''} onChange={txt('chassis')} /></Field><Field label="Motorização"><Input value={f.engine ?? ''} onChange={txt('engine')} /></Field>
        </div>{v.plate_missing_reason && <p className="mt-2 text-xs text-ink-400">Sem placa: {v.plate_missing_reason}</p>}</div>
        <div><p className="mb-2 text-sm font-semibold text-gold-300">Equipamento e chip</p><div className="grid gap-3 sm:grid-cols-4">
          <Field label="Rastreador (modelo)"><Input value={f.tracker_model ?? ''} onChange={txt('tracker_model')} /></Field><Field label="IMEI"><Input value={f.equipment_imei ?? ''} onChange={txt('equipment_imei')} /></Field>
          <Field label="Chip (ICCID)"><Input value={f.chip_iccid ?? ''} onChange={txt('chip_iccid')} /></Field><Field label="Linha"><Input value={f.chip_line ?? ''} onChange={txt('chip_line')} /></Field>
          <Field label="Empresa do chip"><Input value={f.chip_company ?? ''} onChange={txt('chip_company')} /></Field><Field label="Operadora"><Input value={f.chip_operator ?? ''} onChange={txt('chip_operator')} /></Field>
          <Field label="Hodômetro inicial"><Input type="number" min={0} value={f.odometer_start ?? ''} onChange={num('odometer_start')} /></Field><Field label="Hodômetro saída"><Input type="number" min={0} value={f.odometer_exit ?? ''} onChange={num('odometer_exit')} /></Field>
          <Field label="FIPE (código)"><Input value={f.fipe_code ?? ''} onChange={txt('fipe_code')} /></Field><Field label="FIPE (valor, R$)"><Input type="number" min={0} value={f.fipe_value_cents == null ? '' : f.fipe_value_cents / 100} onChange={(e) => setF({ ...f, fipe_value_cents: e.target.value === '' ? null : Math.round(Number(e.target.value) * 100) })} /></Field>
          <Field label="Fuso horário"><Select value={f.timezone ?? 'America/Bahia'} onChange={(e) => setF({ ...f, timezone: e.target.value })}>{['America/Bahia', 'America/Sao_Paulo', 'America/Manaus', 'America/Cuiaba', 'America/Belem', 'America/Fortaleza', 'America/Recife', 'America/Rio_Branco', 'America/Noronha'].map((z) => <option key={z}>{z}</option>)}</Select></Field>
          <Field label="Rendimento (km/l)"><Input type="number" min={0} step="0.1" value={f.expected_kmpl ?? ''} onChange={num('expected_kmpl')} /></Field>
          <Field label="Tolerância (%)"><Input type="number" min={0} max={100} value={f.tolerance_pct ?? ''} onChange={num('tolerance_pct')} /></Field>
        </div></div>
        <div><p className="mb-2 text-sm font-semibold text-gold-300">Alertas</p><div className="grid gap-2 sm:grid-cols-3">
          {ALERTS.map(([k, l]) => <Switch key={k} checked={!!f.alerts?.[k]} onChange={(x) => setF({ ...f, alerts: { ...f.alerts, [k]: x } })} label={l} />)}
          {f.alerts?.velocidade && <Field label="Limite de velocidade (km/h)"><Input type="number" min={20} max={200} value={f.alerts?.velocidade_kmh ?? 110} onChange={(e) => setF({ ...f, alerts: { ...f.alerts, velocidade_kmh: Number(e.target.value) } })} /></Field>}
        </div></div>
        <Field label="Observações técnicas"><Textarea value={f.tech_notes ?? ''} onChange={(e) => setF({ ...f, tech_notes: e.target.value || null })} /></Field>
      </fieldset>
      <div className="mt-4 flex flex-wrap gap-2 text-xs">{docs.length ? docs.map(([k, u]) => u && <a key={k} href={u} target="_blank" rel="noopener noreferrer" className="rounded-lg border border-white/10 px-3 py-1.5 text-gold-300 hover:border-gold-500/50">{DOC_LABEL[k] ?? k}</a>) : <span className="text-ink-400">Nenhum documento enviado.</span>}</div>
    </Modal>
  );
}

// ================= IMPORTAÇÃO DE FROTA =================
export function FleetImport({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
  const { tenant } = useAdmin(); const toast = useToast();
  const [customers, setCustomers] = useState<any[]>([]); const [cats, setCats] = useState<any[]>([]); const [customer, setCustomer] = useState('');
  const [sheet, setSheet] = useState<{ rows: any[]; plates: Set<string> } | null>(null); const [busy, setBusy] = useState(false); const [show, setShow] = useState<'erros' | 'todas'>('erros');
  const [catsReady, setCatsReady] = useState(false);
  // Validação refeita sempre que planilha ou categorias mudam (evita corrida se o arquivo for escolhido antes de carregar).
  const rows: FleetRow[] | null = useMemo(() => (sheet && catsReady ? validateFleet(sheet.rows, cats, sheet.plates) : null), [sheet, cats, catsReady]);
  useEffect(() => {
    supabase.from('customers').select('id,name,document').eq('tenant_id', tenant!.id).order('name').limit(5000).then((r) => setCustomers(r.data ?? []));
    supabase.from('vehicle_categories').select('id,name,slug').eq('tenant_id', tenant!.id).eq('active', true).then((r) => { setCats(r.data ?? []); setCatsReady(true); });
  }, [tenant?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const read = async (f: File) => {
    try {
      const parsed = await parseSheet(f);
      if (parsed.length > 2000) return toast('error', 'Limite de 2.000 linhas por importação');
      const ex = await supabase.from('vehicles').select('plate').eq('tenant_id', tenant!.id).neq('status', 'inactive').not('plate', 'is', null).limit(50000);
      setSheet({ rows: parsed, plates: new Set((ex.data ?? []).map((x: any) => x.plate)) });
    } catch (e: any) { toast('error', e.message); }
  };
  const ok = rows?.filter((r) => r.ok) ?? []; const bad = rows?.filter((r) => !r.ok) ?? [];
  const confirm = async () => {
    if (!customer) return toast('error', 'Escolha o cliente');
    setBusy(true);
    const payload = ok.map((r) => ({ ...r.data, tenant_id: tenant!.id, customer_id: customer, category_name: cats.find((c) => c.id === r.data.category_id)?.name, status: 'pending_install', data_submitted_at: new Date().toISOString() }));
    for (let i = 0; i < payload.length; i += 250) {
      const r = await supabase.from('vehicles').insert(payload.slice(i, i + 250));
      if (r.error) { setBusy(false); return toast('error', `Lote ${i / 250 + 1}: ${r.error.code === '23505' ? 'placa ou chassi já cadastrado' : r.error.message}`); }
    }
    setBusy(false); toast('success', `${payload.length} veículos cadastrados`); onDone();
  };
  const list = useMemo(() => (show === 'erros' ? bad : rows ?? []).slice(0, 300), [rows, show]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <Modal open onClose={onClose} wide title="Importar frota (Excel ou CSV)" footer={<><Button variant="ghost" onClick={onClose}>Cancelar</Button><Button loading={busy} disabled={!ok.length || !customer} onClick={confirm}>Cadastrar {ok.length} veículo(s)</Button></>}>
      <div className="grid gap-4 sm:grid-cols-[1fr_auto_auto] sm:items-end">
        <Field label="Cliente da frota"><Select value={customer} onChange={(e) => setCustomer(e.target.value)}><option value="">Selecione…</option>{customers.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</Select></Field>
        <Button variant="outline" icon={<FileSpreadsheet className="size-4" />} onClick={() => download('modelo-frota.csv', FLEET_TEMPLATE)}>Modelo de planilha</Button>
        <label className={`inline-flex h-11 items-center gap-2 rounded-xl bg-gold-500 px-4 text-sm font-semibold text-black ${catsReady ? 'cursor-pointer' : 'pointer-events-none opacity-50'}`}><Upload className="size-4" />{catsReady ? 'Escolher arquivo' : 'Carregando…'}<input type="file" accept=".csv,.xlsx" className="sr-only" disabled={!catsReady} onChange={(e) => { const f = e.target.files?.[0]; if (f) read(f); e.target.value = ''; }} /></label>
      </div>
      {rows && <div className="mt-5">
        <div className="flex flex-wrap items-center gap-3 text-sm"><Badge tone="green">{ok.length} válidas</Badge><Badge tone={bad.length ? 'red' : 'gray'}>{bad.length} com erro</Badge>
          <Segmented value={show} onChange={setShow} options={[{ value: 'erros', label: 'Erros' }, { value: 'todas', label: 'Todas' }]} /></div>
        <div className="mt-3 max-h-[45vh] overflow-auto rounded-xl border border-white/10">
          <table className="w-full text-left text-xs"><thead className="sticky top-0 bg-ink-850 text-ink-300"><tr><th className="p-2">Linha</th><th className="p-2">Placa</th><th className="p-2">Veículo</th><th className="p-2">Filial</th><th className="p-2">Situação</th></tr></thead>
            <tbody>{list.map((r) => <tr key={r.line} className="border-t border-white/5"><td className="p-2">{r.line}</td><td className="p-2 font-mono">{r.data.plate ?? '—'}</td><td className="p-2">{[r.data.brand_name, r.data.model_name, r.data.year].filter(Boolean).join(' ')}</td><td className="p-2">{r.data.branch ?? ''}</td>
              <td className={r.ok ? 'p-2 text-emerald-300' : 'p-2 text-red-300'}>{r.ok ? 'OK' : r.errors.join(', ')}</td></tr>)}</tbody></table>
        </div>
        {bad.length > 0 && <p className="mt-2 text-xs text-ink-400">Linhas com erro não são importadas. Corrija na planilha e importe novamente.</p>}
      </div>}
    </Modal>
  );
}

// ================= FICHA DO CLIENTE =================
const DUN: Record<string, string> = { notice: 'aviso', suspension: 'suspensão possível', rescission: 'rescisão possível' };
/** Ficha única do cliente: cadastro, contratos, veículos (ativar, cancelar, devolução), cobranças e histórico — sem trocar de menu. */
export function CustomerSheet({ c, onClose, onEdit }: { c: any; onClose: () => void; onEdit?: () => void }) {
  const { can, tenant } = useAdmin(); const toast = useToast();
  const [d, setD] = useState<any | null>(null); const [tab, setTab] = useState<'resumo' | 'contratos' | 'veiculos' | 'pagamentos' | 'historico'>('resumo'); const go = useNavigate();
  const [veh, setVeh] = useState<any>(null); const [act, setAct] = useState<null | { kind: 'install' | 'cancel'; v: any }>(null); const [form, setForm] = useState<any>({}); const [busy, setBusy] = useState(false);
  const [n, setN] = useState(0); const reload = () => setN((x) => x + 1);
  useEffect(() => {
    (async () => {
      const [quotes, vehicles, payments, tickets, stock] = await Promise.all([
        supabase.from('quotes').select('id,code,quote_status,contract_status,payment_status,payment_method,adhesion_method,term_months,adhesion_total_cents,monthly_total_cents,contract_total_cents,created_at,whatsapp').eq('customer_id', c.id).order('created_at'),
        supabase.from('vehicles').select('*').eq('customer_id', c.id).order('created_at'),
        supabase.from('payments').select('id,quote_id,vehicle_id,kind,installment,amount_cents,due_date,status,approved_at,method,boleto_line,pix_payload,dunning_stage,last_attempt_status,simulated').eq('customer_id', c.id).order('due_date'),
        supabase.from('tickets').select('id,protocol,title,status,created_at').eq('customer_id', c.id).order('created_at', { ascending: false }),
        supabase.from('equipment_stock').select('id,kind,identifier,model,operator,company,status').eq('tenant_id', c.tenant_id).eq('status', 'in_stock').limit(500),
      ]);
      const ids = (quotes.data ?? []).map((q: any) => q.id);
      const fin = can('owner', 'financial') && ids.length ? (await supabase.from('quote_financials').select('quote_id,snapshot').in('quote_id', ids)).data ?? [] : [];
      const [contracts, installs, subs] = ids.length ? await Promise.all([
        supabase.from('contracts').select('quote_id,status,validation_code,template_version,accepted_at').in('quote_id', ids).then((r) => r.data ?? []),
        supabase.from('installations').select('quote_id,status,scheduled_date,scheduled_time').in('quote_id', ids).then((r) => r.data ?? []),
        can('owner', 'financial') ? supabase.from('card_installment_plans').select('quote_id,status,installments,installment_cents,total_cents,refund_requested_cents,refunded_cents,card_last4').in('quote_id', ids).in('status', ['authorized', 'partially_refunded', 'refunded']).then((r) => r.data ?? []) : Promise.resolve([])]) : [[], [], []];
      const events = ids.length ? (await supabase.from('quote_events').select('type,message,created_at').in('quote_id', ids).order('created_at', { ascending: false }).limit(200)).data ?? [] : [];
      setD({ quotes: quotes.data ?? [], vehicles: vehicles.data ?? [], payments: payments.data ?? [], tickets: tickets.data ?? [], stock: stock.data ?? [], fin, events, contracts, installs, subs });
    })();
  }, [c.id, n]); // eslint-disable-line react-hooks/exhaustive-deps
  const today = new Date().toISOString().slice(0, 10);
  const won = d?.quotes.filter((q: any) => q.contract_status === 'accepted') ?? [];
  const contractual = won.reduce((s: number, q: any) => s + Number(q.contract_total_cents ?? 0), 0);
  const pays = d?.payments ?? [];
  const received = pays.filter((p: any) => p.status === 'approved').reduce((s: number, p: any) => s + Number(p.amount_cents), 0);
  const open = pays.filter((p: any) => p.status === 'awaiting');
  const overdue = open.filter((p: any) => p.due_date && p.due_date < today);
  const next = open.filter((p: any) => p.kind === 'monthly' && (!p.due_date || p.due_date >= today))[0];
  const internal = d?.fin.map((f: any) => { const q = d.quotes.find((x: any) => x.id === f.quote_id); return f.snapshot?.result?.tiers?.[q?.selected_tier ?? 'essencial']?.internal; }).filter(Boolean) ?? [];
  const sum = (k: string) => internal.reduce((s: number, x: any) => s + Number(x?.[k] ?? 0), 0);
  const [isDemo, setIsDemo] = useState(false);
  useEffect(() => { supabase.from('tenants').select('is_demo').eq('id', c.tenant_id).maybeSingle().then((r) => setIsDemo(!!(r.data as any)?.is_demo)); }, [c.tenant_id]);
  const run = async (fn: () => PromiseLike<any>, ok: string) => {
    setBusy(true);
    try { const r = await fn(); if (r?.error) throw new Error(r.error.message); toast('success', ok); setAct(null); reload(); }
    catch (e: any) { toast('error', e.message); } finally { setBusy(false); }
  };
  const install = () => run(() => supabase.rpc('staff_install_vehicle', { p_vehicle: act!.v.id, p_data: { imei: form.imei, iccid: form.iccid, line: form.line, operator: form.operator, company: form.company } }), 'Veículo ativado. Mensalidades geradas (1ª grátis).');
  const cancel = () => run(() => supabase.rpc('staff_cancel_vehicle', { p_vehicle: act!.v.id, p_reason: form.reason ?? '', p_returned: !!form.returned }), 'Serviço cancelado. Parcelas futuras canceladas.');
  const pickStock = (kind: string, id: string) => { const it = d.stock.find((x: any) => x.id === id); if (!it) return; setForm((f: any) => kind === 'tracker' ? { ...f, imei: it.identifier } : { ...f, iccid: it.identifier, operator: it.operator ?? f.operator, company: it.company ?? f.company }); };
  return (
    <Modal open onClose={onClose} wide title={c.name}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-ink-300">{c.person_type === 'pj' ? 'CNPJ' : 'CPF'} {c.document ?? '—'} · {c.email ?? 'sem e-mail'} · {c.phone ?? ''} · {[c.address_city, c.address_state].filter(Boolean).join('/')}</p>
        <div className="flex flex-wrap gap-2">
          {onEdit && can('owner', 'commercial') && <Button size="sm" variant="dark" onClick={onEdit}>Editar cadastro</Button>}
          {can('owner', 'commercial') && <Button size="sm" onClick={() => go(`/admin/novo-cliente?cliente=${c.id}`)} icon={<Plus className="size-4" />}>Adicionar veículos</Button>}
        </div>
      </div>
      <Segmented className="mt-4" value={tab} onChange={setTab} options={[{ value: 'resumo', label: 'Resumo' }, { value: 'contratos', label: `Contratos (${d?.quotes.length ?? 0})` }, { value: 'veiculos', label: `Veículos (${d?.vehicles.length ?? 0})` }, { value: 'pagamentos', label: 'Financeiro' }, { value: 'historico', label: 'Histórico' }]} />
      {!d ? <Spinner className="mt-6" /> : tab === 'resumo' ? (
        <div className="mt-4 grid gap-3 sm:grid-cols-3">
          <Stat label="Veículos ativos" value={`${d.vehicles.filter((v: any) => v.status === 'active').length} de ${d.vehicles.length}`} /><Stat label="Contratos aceitos" value={won.length} /><Stat label="Receita contratual (prevista)" value={fmtBRL(contractual)} />
          <Stat label="Recebido" value={fmtBRL(received)} tone="green" /><Stat label="Em atraso" value={`${overdue.length} · ${fmtBRL(overdue.reduce((s: number, p: any) => s + Number(p.amount_cents), 0))}`} tone="amber" />
          <Stat label="Próxima cobrança" value={next ? `${fmtBRL(next.amount_cents)} · ${fmtDate(next.due_date)}` : '—'} />
          {can('owner', 'financial') && internal.length > 0 && <>
            <Stat label="Lucro estimado" value={fmtBRL(sum('result'))} /><Stat label="Capital necessário" value={fmtBRL(sum('capital'))} />
            <Stat label="Margem média" value={`${(internal.reduce((s: number, x: any) => s + Number(x.marginBp ?? 0), 0) / internal.length / 100).toFixed(1)}%`} /></>}
        </div>
      ) : tab === 'contratos' ? (
        <ul className="mt-4 space-y-2 text-sm">{d.quotes.map((q: any) => {
          const ct = d.contracts.find((x: any) => x.quote_id === q.id); const ins = d.installs.find((x: any) => x.quote_id === q.id); const sub = d.subs.find((x: any) => x.quote_id === q.id);
          return (
            <li key={q.id} className="rounded-xl border border-white/10 p-3">
              <div className="flex flex-wrap items-center justify-between gap-2"><span className="font-mono text-xs">{q.code}</span><span className="text-xs text-ink-400">{q.term_months} meses · adesão {fmtBRL(q.adhesion_total_cents ?? 0)} ({PAYM[q.adhesion_method ?? q.payment_method] ?? '—'}{q.adhesion_method === 'cartao' ? ' à vista' : ''}) · {fmtBRL(q.monthly_total_cents ?? 0)}/mês ({q.payment_method === 'cartao' ? 'cartão parcelado' : PAYM[q.payment_method] ?? 'forma não escolhida'})</span></div>
              <p className="mt-1 text-xs text-ink-300">Contrato: {ct ? (ct.status === 'accepted' ? `aceito em ${fmtDate(ct.accepted_at, true)}` : 'aguardando aceite') + ` · v${ct.template_version} · ${ct.validation_code ?? ''}` : 'não emitido'}
                {' · '}Adesão: {statusText('payment_status', q.payment_status)}{' · '}Instalação: {ins ? statusText('installation_status', ins.status) : 'não liberada'}
                {sub ? ` · Cartão final ${sub.card_last4 ?? ''}: ${sub.installments}x ${fmtBRL(sub.installment_cents)}, autorizado ${fmtBRL(sub.total_cents)}${Number(sub.refunded_cents) ? `, estornado ${fmtBRL(sub.refunded_cents)}` : ''}${Number(sub.refund_requested_cents) > Number(sub.refunded_cents) ? `, estorno pendente ${fmtBRL(Number(sub.refund_requested_cents) - Number(sub.refunded_cents))}` : ''}`
                  : q.payment_method === 'cartao' && q.payment_status === 'approved' ? ' · Parcelado no cartão: aguardando autorização do cliente' : ''}</p>
              <div className="mt-2 flex flex-wrap gap-2"><Button size="sm" variant="dark" onClick={() => go(`/admin/novo-cliente?q=${q.id}`)}>Continuar no fluxo guiado</Button><Button size="sm" variant="ghost" onClick={() => go(`/admin/orcamentos/${q.id}`)}>Abrir orçamento</Button>
                {!sub && q.payment_method === 'cartao' && q.payment_status === 'approved' && can('owner', 'financial', 'commercial') && isDemo && <Button size="sm" variant="ghost" loading={busy} onClick={() => confirm('Passar as mensalidades para PIX? O valor é recalculado e a alteração fica registrada no contrato.') && run(() => api('admin/billing/method', { auth: true, body: { tenant_id: tenant!.id, quote_id: q.id, method: 'pix' } }), 'Mensalidades por PIX. Instalação liberada.')}>Mensalidades por PIX</Button>}</div>
            </li>
          );
        })}</ul>
      ) : tab === 'veiculos' ? (
        <ul className="mt-4 divide-y divide-white/5 text-sm">{d.vehicles.map((v: any) => {
          const vp = pays.filter((p: any) => p.vehicle_id === v.id && p.kind === 'monthly'); const nx = vp.find((p: any) => p.status === 'awaiting');
          return (
            <li key={v.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
              <button type="button" className="text-left hover:text-gold-300" onClick={() => setVeh(v)}>
                <span className="font-medium">{v.plate ?? v.nickname ?? 'sem placa'}</span> · {[v.brand_name, v.model_name, v.year].filter(Boolean).join(' ')} · {v.tier === 'premium' ? 'Premium' : 'Essencial'}
                <span className="block text-xs text-ink-400">{v.equipment_imei ? `IMEI ${v.equipment_imei}` : 'sem rastreador'}{v.chip_iccid ? ` · chip ${v.chip_iccid}` : ''}{nx ? ` · próxima ${fmtBRL(nx.amount_cents)} em ${fmtDate(nx.due_date)}` : ''}{v.status === 'inactive' ? ` · ${v.equipment_returned_at ? 'equipamento devolvido' : 'devolução pendente (comodato)'}` : ''}</span>
              </button>
              <span className="flex flex-wrap items-center gap-2"><StatusBadge group="vehicle_status" value={v.status} />
                {v.status === 'pending_install' && can('owner', 'commercial') && <Button size="sm" onClick={() => { setForm({}); setAct({ kind: 'install', v }); }}>Ativar</Button>}
                {v.status !== 'inactive' && can('owner', 'commercial') && <Button size="sm" variant="ghost" onClick={() => { setForm({}); setAct({ kind: 'cancel', v }); }}>Cancelar serviço</Button>}
                {v.status === 'inactive' && !v.equipment_returned_at && can('owner', 'commercial', 'installer') && <Button size="sm" variant="dark" loading={busy} onClick={() => run(() => supabase.rpc('staff_equipment_return', { p_vehicle: v.id }), 'Devolução registrada.')}>Registrar devolução</Button>}</span>
            </li>
          );
        })}</ul>
      ) : tab === 'pagamentos' ? (
        <div className="mt-4">
          <div className="grid gap-3 sm:grid-cols-4"><Stat label="Pagas" value={`${pays.filter((p: any) => p.status === 'approved').length} · ${fmtBRL(received)}`} tone="green" /><Stat label="Pendentes" value={`${open.length} · ${fmtBRL(open.reduce((s: number, p: any) => s + Number(p.amount_cents), 0))}`} />
            <Stat label="Em atraso" value={`${overdue.length}`} tone="amber" /><Stat label="Próxima cobrança" value={next ? fmtDate(next.due_date) : '—'} /></div>
          <ul className="mt-4 divide-y divide-white/5 text-sm">{pays.map((p: any) => {
            const v = d.vehicles.find((x: any) => x.id === p.vehicle_id);
            return (
              <li key={p.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <span>{p.kind === 'adhesion' ? 'Adesão' : `Mensalidade ${p.installment}`}{v ? ` · ${v.plate ?? v.nickname ?? ''}` : ''} · {fmtDate(p.due_date)} · {PAYM[p.method] ?? p.method}</span>
                <span className="flex items-center gap-2">{fmtBRL(p.amount_cents)} · {statusText('payment_status', p.status)}{p.dunning_stage && p.status === 'awaiting' && <Badge tone="red">{DUN[p.dunning_stage]}</Badge>}{p.simulated && <Badge tone="blue">simulação</Badge>}
                  {isDemo && p.status === 'awaiting' && (p.boleto_line || p.pix_payload) && can('owner', 'financial') && <Button size="sm" variant="ghost" loading={busy} onClick={() => run(() => api('admin/billing/boleto-paid', { auth: true, body: { tenant_id: tenant!.id, payment_id: p.id } }), 'Pagamento confirmado (aviso simulado do banco).')}>Simular pagamento</Button>}</span>
              </li>
            );
          })}</ul>
        </div>
      ) : (
        <ul className="mt-4 space-y-2 text-sm">{[...d.events.map((e: any) => ({ at: e.created_at, t: e.message })), ...d.tickets.map((t: any) => ({ at: t.created_at, t: `Ticket ${t.protocol}: ${t.title}` }))]
          .sort((a, b) => b.at.localeCompare(a.at)).map((e, i) => <li key={i}><span className="text-xs text-ink-400">{fmtDate(e.at, true)}</span> — {e.t}</li>)}</ul>
      )}
      {veh && <VehicleSheet v={{ ...veh, customer: c }} onClose={() => setVeh(null)} onSaved={() => { setVeh(null); reload(); }} />}
      {act && (
        <Modal open onClose={() => setAct(null)} title={`${act.kind === 'install' ? 'Ativar' : 'Cancelar serviço'} — ${act.v.plate ?? act.v.nickname ?? 'veículo'}`}
          footer={<Button loading={busy} variant={act.kind === 'cancel' ? 'danger' : 'gold'} onClick={act.kind === 'install' ? install : cancel}>{act.kind === 'install' ? 'Ativar veículo' : 'Confirmar cancelamento'}</Button>}>
          {act.kind === 'install' ? <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Rastreador do estoque"><Select value="" onChange={(e) => pickStock('tracker', e.target.value)}><option value="">Escolher…</option>{d.stock.filter((x: any) => x.kind === 'tracker').map((x: any) => <option key={x.id} value={x.id}>{x.identifier} {x.model ?? ''}</option>)}</Select></Field>
            <Field label="IMEI"><Input value={form.imei ?? ''} onChange={(e) => setForm({ ...form, imei: e.target.value })} /></Field>
            <Field label="Chip do estoque"><Select value="" onChange={(e) => pickStock('chip', e.target.value)}><option value="">Escolher…</option>{d.stock.filter((x: any) => x.kind === 'chip').map((x: any) => <option key={x.id} value={x.id}>{x.identifier} {x.operator ?? ''}</option>)}</Select></Field>
            <Field label="Chip (ICCID)"><Input value={form.iccid ?? ''} onChange={(e) => setForm({ ...form, iccid: e.target.value })} /></Field>
            <p className="text-xs text-ink-400 sm:col-span-2">Ao ativar, as mensalidades deste veículo são geradas automaticamente: a 1ª é grátis e as seguintes vencem conforme a forma de pagamento do contrato.</p>
          </div> : <div className="space-y-3">
            <Field label="Motivo"><Input value={form.reason ?? ''} onChange={(e) => setForm({ ...form, reason: e.target.value })} /></Field>
            <Switch checked={!!form.returned} onChange={(x) => setForm({ ...form, returned: x })} label="Equipamento já devolvido" />
            <p className="text-xs text-ink-400">Somente as mensalidades futuras em aberto são canceladas; as vencidas continuam devidas. Sem devolução, o equipamento fica marcado como comodato pendente.</p>
          </div>}
        </Modal>
      )}
    </Modal>
  );
}
const PAYM: Record<string, string> = { cartao: 'Cartão', boleto: 'Boleto', pix: 'PIX', dinheiro: 'Dinheiro', transferencia: 'Transferência', outro: 'Outro' };
