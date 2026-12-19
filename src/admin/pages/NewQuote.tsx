import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Plus, Trash2, Calculator, Copy, MessageCircle } from 'lucide-react';
import { api } from '@/lib/api';
import { Button, Card, Field, Input, Select, Textarea, Switch, Notice, Badge, Spinner, Modal, useToast } from '@/components/ui';
import { fmtBRL, fmtPct, parseBRL } from '@/shared/money';
import { maskPhone, onlyDigits, maskDoc } from '@/shared/validators';
import type { PublicConfig } from '@/lib/types';
import { PageHeader, FieldInput } from '../components';
import { useAdmin } from '../ctx';
import { waMessage, waTo } from '../whats';

interface Row { category_id: string; brand_id?: string; brand_name?: string; model_id?: string; model_name?: string; year?: number; quantity: number; ovE?: string; ovEA?: string; ovP?: string; ovPA?: string }

export default function NewQuote() {
  const { tenant, can } = useAdmin(); const toast = useToast(); const nav = useNavigate();
  const owner = can('owner');
  const [cfg, setCfg] = useState<PublicConfig | null>(null);
  const [f, setF] = useState({ customer_type: 'pf', contact_name: '', company_name: '', trade_name: '', responsible_name: '', document: '', whatsapp: '', email: '', city: '', partner_link: 'none', partner_offer_id: '', term: 24, notes: '' });
  const [rows, setRows] = useState<Row[]>([{ category_id: '', quantity: 1 }]);
  const [disc, setDisc] = useState(0); const [marginOverride, setMarginOverride] = useState(false);
  const [preview, setPreview] = useState<any>(null); const [busy, setBusy] = useState<string | null>(null);
  const [created, setCreated] = useState<{ link: string; code: string; id: string } | null>(null);
  useEffect(() => { if (tenant) api<PublicConfig>(`config?tenant=${tenant.slug}`).then((c) => { setCfg(c); setF((x) => ({ ...x, city: c.company.city ?? '', term: c.rules.default_term })); }).catch((e) => toast('error', e.message)); }, [tenant?.slug]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!cfg) return <div className="flex justify-center p-20"><Spinner /></div>;

  const valid = rows.filter((r) => r.category_id);
  const overrides = owner ? valid.flatMap((r, i) => [
    ...(r.ovE || r.ovEA ? [{ key: `i${i}`, tier: 'essencial', ...(r.ovE ? { monthly_cents: parseBRL(r.ovE) } : {}), ...(r.ovEA ? { adhesion_cents: parseBRL(r.ovEA) } : {}) }] : []),
    ...(r.ovP || r.ovPA ? [{ key: `i${i}`, tier: 'premium', ...(r.ovP ? { monthly_cents: parseBRL(r.ovP) } : {}), ...(r.ovPA ? { adhesion_cents: parseBRL(r.ovPA) } : {}) }] : []),
  ]) : [];
  const items = valid.map(({ ovE: _a, ovEA: _b, ovP: _c, ovPA: _d, ...r }) => r);
  const body = { tenant_id: tenant!.id, ...f, document: onlyDigits(f.document) || undefined, whatsapp: onlyDigits(f.whatsapp), partner_offer_id: f.partner_offer_id || undefined, items, manualDiscountBp: disc, overrides, marginOverride };

  const doPreview = async () => {
    if (!items.length) return toast('error', 'Adicione um veículo');
    setBusy('preview');
    try { setPreview(await api('admin/preview', { auth: true, body })); } catch (e: any) { toast('error', e.message); } finally { setBusy(null); }
  };
  const create = async () => {
    setBusy('create');
    try { const r = await api<{ token: string; code: string; id: string }>('admin/quote', { auth: true, body }); setCreated({ link: `${location.origin}/p/${r.token}`, code: r.code, id: r.id }); }
    catch (e: any) { toast('error', e.message); } finally { setBusy(null); }
  };
  const set = (k: keyof typeof f) => (e: any) => setF({ ...f, [k]: e.target.value });
  const xgs = cfg.partners.find((p) => p.slug === 'xgs');
  const res = preview?.result;

  return (
    <div className="space-y-6">
      <PageHeader title="Proposta manual" subtitle="Crie propostas para atendimentos por telefone/WhatsApp, condições empresariais ou especiais. Toda proposta é validada pela margem mínima." />
      <Card className="p-5">
        <div className="grid gap-4 sm:grid-cols-3">
          <Field label="Tipo"><Select value={f.customer_type} onChange={set('customer_type')}><option value="pf">Pessoa física</option><option value="pj">Empresa</option><option value="frota">Frota</option></Select></Field>
          {f.customer_type !== 'pf' && <Field label="Razão social"><Input value={f.company_name} onChange={set('company_name')} /></Field>}
          {f.customer_type !== 'pf' && <Field label="Nome fantasia"><Input value={f.trade_name} onChange={set('trade_name')} /></Field>}
          <Field label="Nome do contato"><Input value={f.contact_name} onChange={set('contact_name')} /></Field>
          {f.customer_type !== 'pf' && <Field label="Responsável"><Input value={f.responsible_name} onChange={set('responsible_name')} /></Field>}
          <Field label="WhatsApp"><Input value={maskPhone(f.whatsapp)} onChange={(e) => setF({ ...f, whatsapp: onlyDigits(e.target.value) })} /></Field>
          <Field label="Cidade"><Input value={f.city} onChange={set('city')} /></Field>
          <Field label="E-mail"><Input value={f.email} onChange={set('email')} /></Field>
          <Field label="CPF/CNPJ"><Input value={maskDoc(f.document)} onChange={(e) => setF({ ...f, document: onlyDigits(e.target.value) })} /></Field>
          <Field label="Parceria"><Select value={f.partner_link} onChange={set('partner_link')}><option value="none">Nenhuma</option><option value="xgs">XGS</option><option value="marte">Marte Track</option><option value="combo">XGS + Marte</option></Select></Field>
          {(f.partner_link === 'xgs' || f.partner_link === 'combo') && <Field label="Plano XGS"><Select value={f.partner_offer_id} onChange={set('partner_offer_id')}><option value="">—</option>{xgs?.offers.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}</Select></Field>}
          <Field label="Prazo"><Select value={f.term} onChange={(e) => setF({ ...f, term: Number(e.target.value) })}>{cfg.rules.allowed_terms.map((t) => <option key={t} value={t}>{t} meses</option>)}</Select></Field>
        </div>
      </Card>

      <Card className="p-5">
        <p className="mb-3 font-semibold">Veículos</p>
        <div className="space-y-3">
          {rows.map((r, i) => {
            const brands = cfg.brands.filter((b) => cfg.models.some((m) => m.brand_id === b.id && m.category_id === r.category_id));
            const models = cfg.models.filter((m) => m.brand_id === r.brand_id && m.category_id === r.category_id);
            const upd = (p: Partial<Row>) => setRows(rows.map((x, j) => (j === i ? { ...x, ...p } : x)));
            return (
              <div key={i} className="rounded-xl bg-ink-850 p-3">
                <div className="grid gap-2 sm:grid-cols-[1fr_1fr_1fr_100px_90px_40px]">
                  <Select value={r.category_id} onChange={(e) => upd({ category_id: e.target.value, brand_id: undefined, model_id: undefined })}><option value="">Categoria…</option>{cfg.categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</Select>
                  <Select value={r.brand_id ?? ''} onChange={(e) => upd({ brand_id: e.target.value || undefined, brand_name: cfg.brands.find((b) => b.id === e.target.value)?.name, model_id: undefined })}><option value="">Marca…</option>{brands.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</Select>
                  {models.length ? <Select value={r.model_id ?? ''} onChange={(e) => upd({ model_id: e.target.value || undefined, model_name: cfg.models.find((m) => m.id === e.target.value)?.name })}><option value="">Modelo…</option>{models.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}</Select>
                    : <Input placeholder="Modelo" value={r.model_name ?? ''} onChange={(e) => upd({ model_name: e.target.value })} />}
                  <Input type="number" placeholder="Ano" value={r.year ?? ''} onChange={(e) => upd({ year: e.target.value ? Number(e.target.value) : undefined })} />
                  <Input type="number" min={1} value={r.quantity} onChange={(e) => upd({ quantity: Math.max(1, Number(e.target.value) || 1) })} />
                  <Button variant="ghost" onClick={() => setRows(rows.filter((_, j) => j !== i))} icon={<Trash2 className="size-4" />} />
                </div>
                {owner && (
                  <div className="mt-2 grid gap-2 sm:grid-cols-4">
                    <Input className="h-10 text-sm" placeholder="Mensal Essencial especial (R$)" value={r.ovE ?? ''} onChange={(e) => upd({ ovE: e.target.value })} />
                    <Input className="h-10 text-sm" placeholder="Adesão Essencial especial (R$)" value={r.ovEA ?? ''} onChange={(e) => upd({ ovEA: e.target.value })} />
                    <Input className="h-10 text-sm" placeholder="Mensal Premium especial (R$)" value={r.ovP ?? ''} onChange={(e) => upd({ ovP: e.target.value })} />
                    <Input className="h-10 text-sm" placeholder="Adesão Premium especial (R$)" value={r.ovPA ?? ''} onChange={(e) => upd({ ovPA: e.target.value })} />
                  </div>
                )}
              </div>
            );
          })}
          <Button variant="outline" size="sm" onClick={() => setRows([...rows, { category_id: '', quantity: 1 }])} icon={<Plus className="size-4" />}>Adicionar linha</Button>
        </div>
      </Card>

      <Card className="p-5">
        <div className="grid items-end gap-4 sm:grid-cols-3">
          <FieldInput f={{ key: 'd', label: 'Desconto especial na mensalidade', type: 'percent', hint: 'Respeita o desconto máximo e a margem mínima.' }} value={disc} onChange={(v) => setDisc(v ?? 0)} />
          {owner && <Switch checked={marginOverride} onChange={setMarginOverride} label="Liberar abaixo da margem mínima (proprietário)" />}
        </div>
        <Field label="Observações internas" className="mt-4"><Textarea value={f.notes} onChange={set('notes')} /></Field>
        <div className="mt-4 flex flex-wrap gap-2">
          <Button variant="dark" loading={busy === 'preview'} onClick={doPreview} icon={<Calculator className="size-4" />}>Calcular</Button>
          <Button loading={busy === 'create'} onClick={create} disabled={!items.length}>Criar proposta</Button>
        </div>
      </Card>

      {res && (
        <Card className="overflow-x-auto p-5">
          <p className="mb-3 font-semibold">Prévia ({res.term} meses · {res.channel})</p>
          {(['essencial', 'premium'] as const).map((t) => { const tr = res.tiers[t]; return (
            <div key={t} className="mb-4">
              <p className="mb-2 flex items-center gap-2 text-sm font-semibold capitalize">{t} {tr.available ? <Badge tone="green">Válida</Badge> : <Badge tone="red">{tr.reason === 'below_margin' ? 'Abaixo da margem' : tr.reason}</Badge>}
                {tr.available && <span className="font-normal text-ink-300">· adesão {fmtBRL(tr.adhesion)} · mensal {fmtBRL(tr.monthly)} · contrato {fmtBRL(tr.contractTotal)}</span>}
                {tr.internal?.result != null && <span className="font-normal text-ink-300">· resultado {fmtBRL(tr.internal.result)} ({fmtPct(tr.internal.marginBp)})</span>}</p>
              <table className="w-full min-w-[560px] text-xs"><tbody>{tr.lines.map((l: any) => (
                <tr key={l.key} className="border-t border-white/5"><td className="py-1.5">{l.category_name} ×{l.quantity}</td><td>{l.appliedTier}</td><td className="text-right">{fmtBRL(l.unitAdhesion)}</td><td className="text-right">{fmtBRL(l.unitMonthly)}</td><td className="text-right">{l.discountBp ? fmtPct(l.discountBp) : ''}</td>
                  <td className="text-right">{l.internal?.unitResult != null ? fmtBRL(l.internal.unitResult) : ''}</td><td className="text-right">{l.internal?.ok ? '✓' : '✗'}</td></tr>))}</tbody></table>
            </div>); })}
          {res.alternativeTerms?.length > 0 && <Notice tone="info">Prazo alternativo válido: {res.alternativeTerms.join(', ')} meses.</Notice>}
        </Card>
      )}

      <Modal open={!!created} onClose={() => nav(`/admin/orcamentos/${created!.id}`)} title={`Proposta ${created?.code} criada`}
        footer={<Button onClick={() => nav(`/admin/orcamentos/${created!.id}`)}>Abrir proposta</Button>}>
        <p className="text-sm text-ink-300">Envie o link ao cliente. Por segurança ele não fica salvo — você pode gerar outro depois.</p>
        <code className="mt-3 block break-all rounded-xl bg-ink-850 p-3 text-xs">{created?.link}</code>
        <div className="mt-3 flex gap-2">
          <Button variant="dark" size="sm" onClick={() => { navigator.clipboard.writeText(created!.link); toast('success', 'Copiado'); }} icon={<Copy className="size-4" />}>Copiar</Button>
          <Button variant="success" size="sm" onClick={() => window.open(waTo(onlyDigits(f.whatsapp), waMessage('link', { ...f, code: created!.code }, cfg.company.name, created!.link)), '_blank')} icon={<MessageCircle className="size-4" />}>Enviar no WhatsApp</Button>
        </div>
      </Modal>
    </div>
  );
}
