import { useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Plus, CheckCircle2, Eye, FileDown, ShieldCheck } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { api } from '@/lib/api';
import { Button, Card, Field, Input, Modal, Segmented, Textarea, Notice, useToast } from '@/components/ui';
import { CONTRACT_FIELDS, LEGACY_FIELDS, renderContract, pendingMarks } from '@/shared/contract';
import { fmtDoc } from '@/shared/validators';
import { fmtBRL } from '@/shared/money';
import type { Company } from '@/lib/types';
import { DataTable, PageHeader, StatusBadge, fmtDate, type Col } from '../components';
import { useAdmin, useData } from '../ctx';

const SAMPLE: Record<string, string> = Object.fromEntries([...CONTRACT_FIELDS, ...LEGACY_FIELDS].map((f) => [f.key, `[${f.label}]`]));
const company = (name: string): Company => ({ name, slogan: null, about: null, whatsapp: null, email: null, phone: null, city: null, state: null, instagram: null, website: null, logo_url: null, logo_light_url: null });
const download = async (doc: { save: (n: string) => void }, name: string) => doc.save(name);

function DemoPdf({ tpl }: { tpl: any }) {
  const { tenant } = useAdmin(); const toast = useToast();
  const [o, setO] = useState({ person: 'pf', term: '12', scenario: 'misto' }); const [busy, setBusy] = useState(false); const [info, setInfo] = useState<any>(null);
  const run = async () => {
    setBusy(true);
    try {
      const r = await api('admin/contract-preview', { auth: true, body: { tenant_id: tenant!.id, template_id: tpl.id, ...o, term: Number(o.term) } });
      setInfo(r);
      const { contractTextPdf } = await import('@/lib/pdf');
      const doc = await contractTextPdf({ company: company(tenant!.name), title: 'CONTRATO — DEMONSTRAÇÃO', subtitle: `Modelo v${tpl.version} • sem valor contratual`, body: r.text, watermark: 'DEMONSTRAÇÃO — SEM VALIDADE CONTRATUAL',
        certificate: ['Documento de demonstração gerado com preços reais da tabela e contratante/veículos fictícios.', 'Não houve aceite, assinatura ou cobrança.', `Modelo: v${tpl.version} — ${tpl.name} (${tpl.status})`] });
      await download(doc, `contrato-demonstracao-v${tpl.version}-${o.person}-${o.term}m-${o.scenario}.pdf`);
    } catch (e: any) { toast('error', e.message); } finally { setBusy(false); }
  };
  return (
    <div className="mt-4 rounded-xl border border-white/10 p-4">
      <p className="mb-3 text-sm font-semibold">PDF de demonstração <span className="font-normal text-ink-400">— preços reais, dados fictícios, sem valor contratual</span></p>
      <div className="flex flex-wrap items-center gap-2">
        <Segmented value={o.person} onChange={(v) => setO({ ...o, person: v })} options={[{ value: 'pf', label: 'Pessoa física' }, { value: 'pj', label: 'Pessoa jurídica' }]} />
        <Segmented value={o.term} onChange={(v) => setO({ ...o, term: v })} options={[{ value: '12', label: '12 meses' }, { value: '24', label: '24 meses' }]} />
        <Segmented value={o.scenario} onChange={(v) => setO({ ...o, scenario: v })} options={[{ value: 'misto', label: '4 veículos, planos mistos' }, { value: 'frota300', label: 'Frota de 300' }]} />
        <Button size="sm" variant="dark" loading={busy} onClick={run} icon={<FileDown className="size-4" />}>Gerar PDF</Button>
      </div>
      {info && <p className="mt-3 text-xs text-ink-400">{info.totals.vehicles} veículo(s), {info.totals.premium} Premium · adesão {fmtBRL(info.totals.adhesion)} · mensal {fmtBRL(info.totals.monthly)} · total {fmtBRL(info.totals.contractTotal)}
        {info.required_missing.length ? <span className="text-red-300"> · campos obrigatórios ausentes: {info.required_missing.join(', ')}</span> : ' · todos os campos obrigatórios preenchidos'}</p>}
    </div>
  );
}

function ApproveForm({ tpl, onDone }: { tpl: any; onDone: () => void }) {
  const toast = useToast(); const [f, setF] = useState({ reviewer: '', registration: '', date: new Date().toISOString().slice(0, 10), confirm: false }); const [busy, setBusy] = useState(false);
  const approve = async () => {
    setBusy(true);
    const r = await supabase.rpc('staff_approve_template', { p_template: tpl.id, p_reviewer: f.reviewer, p_registration: f.registration, p_review_date: f.date, p_confirm: f.confirm });
    setBusy(false); if (r.error) return toast('error', r.error.message); toast('success', 'Modelo aprovado. Ele vale para as novas contratações quando a contratação for liberada.'); onDone();
  };
  return (
    <div className="mt-4 rounded-xl border border-emerald-500/30 bg-emerald-500/5 p-4">
      <p className="mb-3 text-sm font-semibold">Aprovação após revisão jurídica</p>
      <div className="grid gap-3 sm:grid-cols-3">
        <Field label="Responsável pela revisão"><Input value={f.reviewer} onChange={(e) => setF({ ...f, reviewer: e.target.value })} /></Field>
        <Field label="Registro (OAB)"><Input value={f.registration} onChange={(e) => setF({ ...f, registration: e.target.value })} placeholder="OAB-UF 00000" /></Field>
        <Field label="Data da revisão"><Input type="date" value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} /></Field>
      </div>
      <label className="mt-3 flex items-start gap-2 text-sm"><input type="checkbox" checked={f.confirm} onChange={(e) => setF({ ...f, confirm: e.target.checked })} className="mt-1" />
        Confirmo que este texto foi revisado juridicamente e corresponde ao contrato oficial. Versões aprovadas não podem ser alteradas.</label>
      <Button className="mt-3" variant="success" loading={busy} disabled={!f.confirm} onClick={approve} icon={<CheckCircle2 className="size-4" />}>Aprovar modelo</Button>
    </div>
  );
}

function TemplateEditor({ tpl, nextVersion, onClose, onSaved }: { tpl: any; nextVersion: number; onClose: () => void; onSaved: () => void }) {
  const { tenant, can } = useAdmin(); const toast = useToast();
  const [t, setT] = useState({ ...tpl }); const [preview, setPreview] = useState(false); const [busy, setBusy] = useState(false); const [approving, setApproving] = useState(false);
  const ref = useRef<HTMLTextAreaElement>(null);
  const locked = tpl.status !== 'draft' && !!tpl.id;
  const marks = useMemo(() => pendingMarks(t.body ?? ''), [t.body]);
  const dirty = t.body !== tpl.body || t.name !== tpl.name;
  const insert = (k: string) => {
    const el = ref.current; if (!el) return;
    const s = el.selectionStart, e = el.selectionEnd, tag = LEGACY_FIELDS.some((f) => f.key === k) ? `{${k}}` : `{{${k}}}`;
    setT({ ...t, body: t.body.slice(0, s) + tag + t.body.slice(e) });
    requestAnimationFrame(() => { el.focus(); el.selectionStart = el.selectionEnd = s + tag.length; });
  };
  const save = async () => {
    setBusy(true);
    const r = t.id && !locked ? await supabase.from('contract_templates').update({ name: t.name, body: t.body }).eq('id', t.id)
      : await supabase.from('contract_templates').insert({ tenant_id: tenant!.id, name: t.name, body: t.body, version: nextVersion, status: 'draft' });
    setBusy(false); if (r.error) return toast('error', r.error.message); toast('success', locked || !t.id ? `Versão v${nextVersion} criada como rascunho.` : 'Rascunho salvo.'); onSaved();
  };
  return (
    <Modal open onClose={onClose} title={`${t.id ? 'Modelo' : 'Novo modelo'} ${t.version ? `v${t.version}` : `v${nextVersion}`}`} wide
      footer={<><Button variant="ghost" onClick={() => setPreview(!preview)} icon={<Eye className="size-4" />}>{preview ? 'Editar' : 'Pré-visualizar campos'}</Button>
        {can('owner') && <Button loading={busy} onClick={save} disabled={!!t.id && !dirty && !locked}>{locked ? `Salvar como nova versão (v${nextVersion})` : 'Salvar rascunho'}</Button>}</>}>
      {locked && <Notice className="mb-4" tone="info">Versões aprovadas ou arquivadas não são alteradas (preservam o texto dos contratos aceitos). Ao salvar, é criada uma nova versão em rascunho.</Notice>}
      {tpl.legal_review && <Notice className="mb-4" tone="success" title="Revisão jurídica registrada">{tpl.legal_review.reviewer} ({tpl.legal_review.registration}) em {fmtDate(tpl.legal_review.review_date)} · aprovado em {fmtDate(tpl.approved_at, true)}</Notice>}
      {marks.length > 0 ? (
        <Notice className="mb-4" tone="warn" title={`${marks.length} trecho(s) pendente(s) de revisão — aprovação bloqueada`}>
          <ul className="mt-1 max-h-32 list-disc overflow-y-auto pl-5 text-xs">{marks.map((m) => <li key={m.line}>linha {m.line}: {m.text.replace(/\*\*/g, '').slice(0, 140)}</li>)}</ul>
        </Notice>
      ) : !locked && <Notice className="mb-4" tone="info">Nenhuma marcação pendente. A aprovação exige o registro da revisão jurídica.</Notice>}
      <Field label="Nome do modelo"><Input value={t.name} onChange={(e) => setT({ ...t, name: e.target.value })} /></Field>
      {preview ? <pre className="mt-4 max-h-[55vh] overflow-y-auto whitespace-pre-wrap rounded-xl bg-white p-5 font-serif text-sm text-ink-900">{renderContract(t.body, SAMPLE).text}</pre> : (
        <div className="mt-4 grid gap-4 lg:grid-cols-[1fr_220px]">
          <Textarea ref={ref} value={t.body} readOnly={!can('owner')} onChange={(e) => setT({ ...t, body: e.target.value })} className="min-h-[50vh] font-mono text-[13px]" />
          <div><p className="mb-2 text-xs font-semibold uppercase tracking-wider text-ink-400">Campos dinâmicos</p>
            <div className="flex max-h-[50vh] flex-col gap-1 overflow-y-auto">{LEGACY_FIELDS.map((f) => <button key={f.key} type="button" onClick={() => insert(f.key)} title={`{${f.key}}`} className="rounded-lg border border-white/5 px-2.5 py-1.5 text-left text-xs hover:border-gold-500/50 hover:text-gold-300"><span className="font-mono text-gold-400/80">{`{${f.key}}`}</span> {f.label}</button>)}
              <p className="mb-1 mt-3 text-[11px] uppercase tracking-wider text-ink-500">Campos adicionais</p>
              {CONTRACT_FIELDS.map((f) => <button key={f.key} type="button" onClick={() => insert(f.key)} className="rounded-lg border border-white/5 px-2.5 py-1.5 text-left text-xs hover:border-gold-500/50 hover:text-gold-300">{f.label}</button>)}</div></div>
        </div>
      )}
      {t.id && can('owner') && <DemoPdf tpl={tpl} />}
      {t.id && tpl.status === 'draft' && can('owner') && !dirty && marks.length === 0 && (approving ? <ApproveForm tpl={tpl} onDone={onSaved} />
        : <Button className="mt-4" variant="success" onClick={() => setApproving(true)} icon={<ShieldCheck className="size-4" />}>Registrar revisão jurídica e aprovar</Button>)}
    </Modal>
  );
}

function ContractView({ c, onClose }: { c: any; onClose: () => void }) {
  const { tenant } = useAdmin(); const toast = useToast();
  const full = useData(() => supabase.from('contracts').select('*').eq('id', c.id).single(), [c.id]);
  const d = full.data as any;
  const pdf = async () => {
    try {
      const { contractTextPdf, contractCertificate } = await import('@/lib/pdf');
      const doc = await contractTextPdf({ company: company(tenant!.name), title: 'CONTRATO', subtitle: `Proposta ${c.quote?.code} • versão ${d.template_version}`, body: d.rendered_body, certificate: contractCertificate(d),
        watermark: d.status === 'accepted' ? undefined : 'AGUARDANDO ACEITE' });
      await download(doc, `contrato-${c.quote?.code}.pdf`);
    } catch (e: any) { toast('error', e.message); }
  };
  return (
    <Modal open onClose={onClose} wide title={`Contrato ${c.quote?.code ?? ''}`} footer={d && <Button onClick={pdf} icon={<FileDown className="size-4" />}>Baixar PDF</Button>}>
      {!d ? <p className="text-sm text-ink-400">Carregando…</p> : (<>
        <div className="mb-4 grid gap-2 text-xs sm:grid-cols-2">
          <p><span className="text-ink-400">Status:</span> {d.status === 'accepted' ? 'Aceito (imutável)' : d.status === 'cancelled' ? 'Cancelado' : 'Aguardando aceite'}</p>
          <p><span className="text-ink-400">Código de validação:</span> <span className="font-mono">{d.validation_code ?? '—'}</span></p>
          <p className="break-all sm:col-span-2"><span className="text-ink-400">SHA-256 do texto:</span> <span className="font-mono">{d.body_sha256}</span></p>
          {d.accepted_at && <p className="sm:col-span-2"><span className="text-ink-400">Aceite:</span> {fmtDate(d.accepted_at, true)} — {d.accepted_name} ({fmtDoc(d.accepted_document)})</p>}
          {d.evidence_sha256 && <p className="break-all sm:col-span-2"><span className="text-ink-400">SHA-256 das evidências:</span> <span className="font-mono">{d.evidence_sha256}</span></p>}
        </div>
        {d.evidence && <details className="mb-4 text-xs"><summary className="cursor-pointer text-ink-300">Evidências registradas</summary><pre className="mt-2 max-h-48 overflow-auto rounded-lg bg-black/40 p-3">{JSON.stringify(d.evidence, null, 2)}</pre></details>}
        <pre className="max-h-[50vh] overflow-y-auto whitespace-pre-wrap rounded-xl bg-white p-5 font-serif text-sm text-ink-900">{d.rendered_body}</pre>
      </>)}
    </Modal>
  );
}

export default function Contracts() {
  const { tenant, can } = useAdmin(); const nav = useNavigate();
  const [tab, setTab] = useState<'contracts' | 'templates'>('contracts'); const [editing, setEditing] = useState<any>(null); const [viewing, setViewing] = useState<any>(null);
  const contracts = useData(() => supabase.from('contracts').select('id,quote_id,status,accepted_at,accepted_name,accepted_document,template_version,validation_code,created_at,quote:quotes(code,contact_name,company_name)').eq('tenant_id', tenant!.id).order('created_at', { ascending: false }), [tenant?.id]);
  const templates = useData(() => supabase.from('contract_templates').select('*').eq('tenant_id', tenant!.id).order('version', { ascending: false }), [tenant?.id]);
  const list = (templates.data as any[]) ?? [];
  const approved = list.find((t) => t.status === 'approved');
  const nextVersion = list.reduce((m, t) => Math.max(m, t.version ?? 0), 0) + 1;
  const cc: Col<any>[] = [
    { key: 'code', label: 'Proposta', value: (r) => r.quote?.code, render: (r) => <span className="font-mono text-xs">{r.quote?.code}</span> },
    { key: 'name', label: 'Cliente', value: (r) => r.quote?.company_name || r.quote?.contact_name },
    { key: 'template_version', label: 'Versão', value: (r) => `v${r.template_version}` },
    { key: 'validation_code', label: 'Validação', value: (r) => r.validation_code ?? '', render: (r) => <span className="font-mono text-xs">{r.validation_code ?? '—'}</span> },
    { key: 'accepted_at', label: 'Aceite', value: (r) => (r.accepted_at ? `${fmtDate(r.accepted_at, true)} — ${r.accepted_name} (${fmtDoc(r.accepted_document)})` : 'Pendente') },
    { key: 'status', label: 'Status', value: (r) => r.status, render: (r) => <StatusBadge group="contract_status" value={r.status === 'accepted' ? 'accepted' : 'awaiting_acceptance'} /> },
    { key: 'ver', label: '', value: () => '', render: (r) => <Button size="sm" variant="dark" onClick={(e: any) => { e.stopPropagation(); setViewing(r); }} icon={<Eye className="size-4" />}>Ver</Button> },
  ];
  const tc: Col<any>[] = [{ key: 'name', label: 'Modelo' }, { key: 'version', label: 'Versão', value: (r) => `v${r.version}` },
    { key: 'pend', label: 'Pendências', value: (r) => String(pendingMarks(r.body ?? '').length) },
    { key: 'legal', label: 'Revisão jurídica', value: (r) => (r.legal_review ? `${r.legal_review.reviewer} (${r.legal_review.registration})` : '—') },
    { key: 'updated_at', label: 'Atualizado', value: (r) => fmtDate(r.updated_at, true) },
    { key: 'approved_at', label: 'Aprovado em', value: (r) => fmtDate(r.approved_at, true) }, { key: 'status', label: 'Status', value: (r) => r.status, render: (r) => <StatusBadge group="template" value={r.status} /> }];
  return (
    <div>
      <PageHeader title="Contratos" actions={tab === 'templates' && can('owner') && <Button onClick={() => setEditing({ name: 'Contrato de prestação de serviços de rastreamento', body: '' })} icon={<Plus className="size-4" />}>Novo modelo</Button>} />
      {!approved && <Notice className="mb-4" tone="warn" title="Contratação definitiva bloqueada">Nenhum modelo contratual aprovado. A aprovação exige texto sem pendências e o registro da revisão jurídica. Contratação, assinatura definitiva e pagamentos seguem bloqueados nesta versão.</Notice>}
      <Segmented className="mb-4" value={tab} onChange={setTab} options={[{ value: 'contracts', label: 'Contratos' }, { value: 'templates', label: 'Modelos contratuais' }]} />
      {tab === 'contracts' ? <DataTable rows={contracts.data as any[]} loading={contracts.loading} cols={cc} exportName="contratos" searchKeys={['quote.code', 'quote.contact_name', 'quote.company_name', 'accepted_name', 'validation_code']} onRow={(r) => nav(`/admin/orcamentos/${r.quote_id}`)} />
        : <Card className="p-0"><DataTable rows={list} loading={templates.loading} cols={tc} onRow={(r) => setEditing(r)} /></Card>}
      {editing && <TemplateEditor tpl={editing} nextVersion={nextVersion} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); templates.reload(); }} />}
      {viewing && <ContractView c={viewing} onClose={() => setViewing(null)} />}
    </div>
  );
}
