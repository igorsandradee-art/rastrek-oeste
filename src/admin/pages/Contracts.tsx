import { useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Plus, CheckCircle2, Eye } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { Button, Card, Field, Input, Modal, Segmented, Textarea, Notice, useToast } from '@/components/ui';
import { CONTRACT_FIELDS, LEGACY_FIELDS, renderContract } from '@/shared/contract';
import { fmtDoc } from '@/shared/validators';
import { DataTable, PageHeader, StatusBadge, fmtDate, type Col } from '../components';
import { useAdmin, useData } from '../ctx';

const SAMPLE: Record<string, string> = Object.fromEntries([...CONTRACT_FIELDS, ...LEGACY_FIELDS].map((f) => [f.key, `[${f.label}]`]));

function TemplateEditor({ tpl, onClose, onSaved }: { tpl: any; onClose: () => void; onSaved: () => void }) {
  const { tenant, can } = useAdmin(); const toast = useToast();
  const [t, setT] = useState({ ...tpl }); const [preview, setPreview] = useState(false); const [busy, setBusy] = useState(false);
  const ref = useRef<HTMLTextAreaElement>(null);
  const locked = tpl.status !== 'draft' && !!tpl.id;
  const insert = (k: string) => {
    const el = ref.current; if (!el) return;
    const s = el.selectionStart, e = el.selectionEnd, tag = LEGACY_FIELDS.some((f) => f.key === k) ? `{${k}}` : `{{${k}}}`;
    setT({ ...t, body: t.body.slice(0, s) + tag + t.body.slice(e) });
    requestAnimationFrame(() => { el.focus(); el.selectionStart = el.selectionEnd = s + tag.length; });
  };
  const save = async () => {
    setBusy(true);
    const r = t.id && !locked ? await supabase.from('contract_templates').update({ name: t.name, body: t.body }).eq('id', t.id)
      : await supabase.from('contract_templates').insert({ tenant_id: tenant!.id, name: t.name, body: t.body, version: (t.version ?? 0) + (locked ? 1 : 0) || 1, status: 'draft' });
    setBusy(false); if (r.error) return toast('error', r.error.message); toast('success', locked ? 'Nova versão criada como rascunho.' : 'Modelo salvo.'); onSaved();
  };
  const approve = async () => {
    if (!confirm('Aprovar este modelo? Ele passará a ser usado em todas as novas contratações. Confirme que o texto corresponde ao contrato oficial.')) return;
    const r = await supabase.rpc('staff_approve_template', { p_template: t.id });
    if (r.error) toast('error', r.error.message); else { toast('success', 'Modelo aprovado e liberado para contratações.'); onSaved(); }
  };
  return (
    <Modal open onClose={onClose} title={`${t.id ? 'Modelo' : 'Novo modelo'} ${t.version ? `v${t.version}` : ''}`} wide
      footer={<>{t.id && tpl.status === 'draft' && can('owner') && <Button variant="success" className="mr-auto" onClick={approve} icon={<CheckCircle2 className="size-4" />}>Aprovar modelo</Button>}
        <Button variant="ghost" onClick={() => setPreview(!preview)} icon={<Eye className="size-4" />}>{preview ? 'Editar' : 'Pré-visualizar'}</Button>
        {can('owner') && <Button loading={busy} onClick={save}>{locked ? 'Salvar como nova versão' : 'Salvar rascunho'}</Button>}</>}>
      {locked && <Notice className="mb-4" tone="info">Modelos aprovados/arquivados não são alterados (contratos aceitos preservam o texto). Ao salvar, uma nova versão em rascunho será criada.</Notice>}
      <Notice className="mb-4" tone="warn">Cole aqui o contrato oficial fornecido pela franquia/assessoria jurídica. O sistema não cria cláusulas. Trechos com “[PENDENTE” impedem a aprovação.</Notice>
      <Field label="Nome do modelo"><Input value={t.name} onChange={(e) => setT({ ...t, name: e.target.value })} /></Field>
      {preview ? <pre className="mt-4 max-h-[55vh] overflow-y-auto whitespace-pre-wrap rounded-xl bg-white p-5 font-serif text-sm text-ink-900">{renderContract(t.body, SAMPLE).text}</pre> : (
        <div className="mt-4 grid gap-4 lg:grid-cols-[1fr_220px]">
          <Textarea ref={ref} value={t.body} onChange={(e) => setT({ ...t, body: e.target.value })} className="min-h-[50vh] font-mono text-[13px]" />
          <div><p className="mb-2 text-xs font-semibold uppercase tracking-wider text-ink-400">Campos dinâmicos</p>
            <div className="flex max-h-[50vh] flex-col gap-1 overflow-y-auto">{LEGACY_FIELDS.map((f) => <button key={f.key} type="button" onClick={() => insert(f.key)} title={`{${f.key}}`} className="rounded-lg border border-white/5 px-2.5 py-1.5 text-left text-xs hover:border-gold-500/50 hover:text-gold-300"><span className="font-mono text-gold-400/80">{`{${f.key}}`}</span> {f.label}</button>)}
              <p className="mb-1 mt-3 text-[11px] uppercase tracking-wider text-ink-500">Campos adicionais</p>
              {CONTRACT_FIELDS.map((f) => <button key={f.key} type="button" onClick={() => insert(f.key)} className="rounded-lg border border-white/5 px-2.5 py-1.5 text-left text-xs hover:border-gold-500/50 hover:text-gold-300">{f.label}</button>)}</div></div>
        </div>
      )}
    </Modal>
  );
}

export default function Contracts() {
  const { tenant, can } = useAdmin(); const nav = useNavigate();
  const [tab, setTab] = useState<'contracts' | 'templates'>('contracts'); const [editing, setEditing] = useState<any>(null);
  const contracts = useData(() => supabase.from('contracts').select('id,quote_id,status,accepted_at,accepted_name,accepted_document,template_version,created_at,quote:quotes(code,contact_name,company_name)').eq('tenant_id', tenant!.id).order('created_at', { ascending: false }), [tenant?.id]);
  const templates = useData(() => supabase.from('contract_templates').select('*').eq('tenant_id', tenant!.id).order('created_at', { ascending: false }), [tenant?.id]);
  const approved = (templates.data as any[])?.find((t) => t.status === 'approved');
  const cc: Col<any>[] = [
    { key: 'code', label: 'Proposta', value: (r) => r.quote?.code, render: (r) => <span className="font-mono text-xs">{r.quote?.code}</span> },
    { key: 'name', label: 'Cliente', value: (r) => r.quote?.company_name || r.quote?.contact_name },
    { key: 'template_version', label: 'Versão', value: (r) => `v${r.template_version}` },
    { key: 'accepted_at', label: 'Aceite', value: (r) => (r.accepted_at ? `${fmtDate(r.accepted_at, true)} — ${r.accepted_name} (${fmtDoc(r.accepted_document)})` : 'Pendente') },
    { key: 'status', label: 'Status', value: (r) => r.status, render: (r) => r.status === 'accepted' ? <StatusBadge group="contract_status" value="accepted" /> : <StatusBadge group="contract_status" value="awaiting_acceptance" /> },
  ];
  const tc: Col<any>[] = [{ key: 'name', label: 'Modelo' }, { key: 'version', label: 'Versão', value: (r) => `v${r.version}` }, { key: 'updated_at', label: 'Atualizado', value: (r) => fmtDate(r.updated_at, true) },
    { key: 'approved_at', label: 'Aprovado em', value: (r) => fmtDate(r.approved_at, true) }, { key: 'status', label: 'Status', value: (r) => r.status, render: (r) => <StatusBadge group="template" value={r.status} /> }];
  return (
    <div>
      <PageHeader title="Contratos" actions={tab === 'templates' && can('owner') && <Button onClick={() => setEditing({ name: 'Contrato de prestação de serviços de rastreamento', body: '' })} icon={<Plus className="size-4" />}>Novo modelo</Button>} />
      {!approved && <Notice className="mb-4" tone="warn" title="Contratação definitiva bloqueada">Nenhum modelo contratual aprovado. Clientes podem enviar dados, mas o aceite só é liberado após aprovar o modelo com o contrato oficial.</Notice>}
      <Segmented className="mb-4" value={tab} onChange={setTab} options={[{ value: 'contracts', label: 'Contratos' }, { value: 'templates', label: 'Modelos contratuais' }]} />
      {tab === 'contracts' ? <DataTable rows={contracts.data as any[]} loading={contracts.loading} cols={cc} exportName="contratos" searchKeys={['quote.code', 'quote.contact_name', 'quote.company_name', 'accepted_name']} onRow={(r) => nav(`/admin/orcamentos/${r.quote_id}`)} />
        : <Card className="p-0"><DataTable rows={templates.data as any[]} loading={templates.loading} cols={tc} onRow={(r) => setEditing(r)} /></Card>}
      {editing && <TemplateEditor tpl={editing} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); templates.reload(); }} />}
    </div>
  );
}
