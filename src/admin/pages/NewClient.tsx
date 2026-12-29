// Fluxo guiado "Novo cliente": cadastro → veículos → planos → vencimento → orçamento/contrato → pagamento → instalação.
// Rascunho salvo neste aparelho até gerar o orçamento; depois, tudo é retomado pelo próprio orçamento (?q=ID).
import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Check, Plus, Trash2, FileDown, MessageCircle, Copy } from 'lucide-react';
import { api } from '@/lib/api';
import { supabase } from '@/lib/supabase';
import { Button, Card, Field, Input, Select, Segmented, Notice, Spinner, useToast, cx } from '@/components/ui';
import { fmtBRL } from '@/shared/money';
import { maskPhone, maskDoc, onlyDigits, isCPF, isCNPJ, isEmail, normalizePhone } from '@/shared/validators';
import { composeTier, normalizeSelection, type Selection } from '@/shared/pricing';
import { DUE_DAYS } from '@/shared/billing';
import { PAY_METHODS, PAY_LABEL, ADHESION_LABEL, type PayMethod } from '@/shared/payments';
import type { PublicConfig, Company } from '@/lib/types';
import { PageHeader, statusText } from '../components';
import { useAdmin } from '../ctx';

const STEPS = ['Cliente', 'Veículos', 'Planos e prazo', 'Forma de pagamento', 'Orçamento e contrato', 'Pagamento', 'Instalação'];
type Person = Record<string, string>;
const YEARS = Array.from({ length: new Date().getFullYear() + 2 - 1980 }, (_, i) => new Date().getFullYear() + 1 - i);
type Item = { category_id: string; quantity: number; premium: number; year?: number | null };
interface Draft { pt: 'pf' | 'pj'; person: Person; items: Item[]; term: number; due: number | null; step: number; quoteId?: string; pay?: PayMethod; adPay?: PayMethod }
const EMPTY: Person = { name: '', trade_name: '', document: '', responsible_name: '', responsible_document: '', birth_date: '', email: '', phone: '', address_zip: '', address_street: '', address_number: '', address_complement: '', address_district: '', address_city: '', address_state: 'BA' };
const company = (name: string): Company => ({ name, slogan: null, about: null, whatsapp: null, email: null, phone: null, city: null, state: null, instagram: null, website: null, logo_url: null, logo_light_url: null });

function Stepper({ step, max, onGo }: { step: number; max: number; onGo: (i: number) => void }) {
  return (
    <ol className="no-scrollbar mb-6 flex gap-2 overflow-x-auto pb-1">
      {STEPS.map((s, i) => (
        <li key={s} className="shrink-0">
          <button type="button" disabled={i > max} onClick={() => onGo(i)} className={cx('flex items-center gap-2 rounded-full border px-3 py-1.5 text-xs transition-colors',
            i === step ? 'border-gold-500 bg-gold-500/10 font-semibold text-gold-300' : i < step || i <= max ? 'border-white/10 text-ink-200 hover:border-white/30' : 'border-white/5 text-ink-500')}>
            <span className={cx('grid size-5 place-items-center rounded-full text-[10px]', i < step ? 'bg-gold-500 text-black' : 'bg-white/10')}>{i < step ? <Check className="size-3" /> : i + 1}</span>{s}
          </button>
        </li>
      ))}
    </ol>
  );
}

export default function NewClient() {
  const { tenant, can } = useAdmin(); const toast = useToast(); const nav = useNavigate();
  const [params, setParams] = useSearchParams(); const quoteId = params.get('q');
  const key = `rk_novo_cliente_${tenant?.id}`;
  const [cfg, setCfg] = useState<PublicConfig | null>(null);
  const [d, setD] = useState<Draft>(() => {
    try { const x = JSON.parse(localStorage.getItem(key) || 'null'); if (x && (!quoteId || x.quoteId === quoteId)) return x; } catch { /* sem rascunho */ }
    return { pt: 'pf', person: { ...EMPTY }, items: [{ category_id: '', quantity: 1, premium: 0 }], term: 12, due: null, step: 0 };
  });
  const [err, setErr] = useState<Record<string, string>>({});
  const [hold, setHold] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [prices, setPrices] = useState<any>(null);
  const [q, setQ] = useState<any>(null); const [link, setLink] = useState<string | null>(null); const [contract, setContract] = useState<any>(null);
  const [payments, setPayments] = useState<any[]>([]); const [inst, setInst] = useState<any>(null);
  const [bankOk, setBankOk] = useState(false); const [sched, setSched] = useState({ date: '', time: '09:00', address: '' });
  const p = d.person; const pj = d.pt === 'pj';
  const set = (patch: Partial<Draft>) => setD((x) => ({ ...x, ...patch }));
  const setP = (k: string) => (e: any) => set({ person: { ...p, [k]: e.target.value } });

  useEffect(() => { if (tenant) api<PublicConfig>(`config?tenant=${tenant.slug}`).then(setCfg).catch((e) => toast('error', e.message)); }, [tenant?.slug]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (!quoteId || d.quoteId === quoteId) try { localStorage.setItem(key, JSON.stringify(d)); } catch { /* indisponível */ } }, [d, key, quoteId]);

  // Retomada pelo orçamento: carrega situação do contrato, pagamentos e instalação.
  const reload = async (id = quoteId) => {
    if (!id) return;
    const [qq, pays, ins] = await Promise.all([
      supabase.from('quotes').select('id,code,contact_name,company_name,whatsapp,term_months,selected_tier,adhesion_total_cents,monthly_total_cents,contract_total_cents,contract_status,payment_status,installation_status,contract_data').eq('id', id).single(),
      supabase.from('payments').select('id,kind,installment,amount_cents,status,due_date,vehicle_id').eq('quote_id', id).order('installment'),
      supabase.from('installations').select('*').eq('quote_id', id).maybeSingle(),
    ]);
    if (qq.error) return toast('error', qq.error.message);
    setQ(qq.data); setPayments(pays.data ?? []); setInst(ins.data);
    try { setContract(await api('admin/quote-contract', { auth: true, body: { tenant_id: tenant!.id, quote_id: id } })); } catch (e: any) { setContract({ error: e.message }); }
  };
  useEffect(() => { if (quoteId && tenant) { void reload(); } }, [quoteId, tenant?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  // Cliente existente (ficha do cliente → Adicionar veículos): cadastro já preenchido, começa pelos veículos.
  const customerId = params.get('cliente');
  useEffect(() => {
    if (!customerId || quoteId || !tenant) return;
    supabase.from('customers').select('*').eq('id', customerId).eq('tenant_id', tenant.id).maybeSingle().then(({ data: c }) => {
      if (!c) return;
      const person = Object.fromEntries(Object.keys(EMPTY).map((k) => [k, (c as any)[k] ?? (EMPTY as any)[k]])) as Person;
      setD({ pt: c.person_type === 'pj' ? 'pj' : 'pf', person, items: [{ category_id: '', quantity: 1, premium: 0 }], term: 12, due: null, step: 1 });
      setParams({}, { replace: true });
    });
  }, [customerId, tenant?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!q) return;
    const s = q.installation_status && !['not_released', 'to_schedule'].includes(q.installation_status) ? 6 : q.contract_status === 'accepted' ? (q.payment_status === 'approved' ? 6 : 5) : 4;
    set({ step: Math.max(4, s) });
  }, [q?.id, q?.contract_status, q?.payment_status]); // eslint-disable-line react-hooks/exhaustive-deps

  const cats = useMemo(() => (cfg?.categories ?? []).filter((c) => c.pricing_mode === 'auto'), [cfg]);
  const items = d.items.filter((i) => i.category_id);
  const sel: Selection = Object.fromEntries(items.map((i, k) => [`i${k}`, i.premium]));
  const loadPrices = async (term = d.term) => {
    if (!items.length) return;
    setBusy('prices');
    try { setPrices(await api('admin/preview', { auth: true, body: { tenant_id: tenant!.id, items: items.map(({ category_id, quantity, year }) => ({ category_id, quantity, year })), term } })); }
    catch (e: any) { toast('error', e.message); } finally { setBusy(null); }
  };
  useEffect(() => { if (d.step === 2 && !q) void loadPrices(); }, [d.step, d.term, JSON.stringify(items.map((i) => [i.category_id, i.quantity, i.year]))]); // eslint-disable-line react-hooks/exhaustive-deps
  const mixed = useMemo(() => {
    const r = prices?.result; if (!r) return null;
    return composeTier(r.tiers.essencial, r.tiers.premium, normalizeSelection(r.tiers.essencial, r.tiers.premium, sel, 'essencial'), d.term);
  }, [prices, JSON.stringify(sel), d.term]); // eslint-disable-line react-hooks/exhaustive-deps

  const validPerson = () => {
    const e: Record<string, string> = {};
    if (p.name.trim().length < 3) e.name = 'Obrigatório';
    if (pj ? !isCNPJ(p.document) : !isCPF(p.document)) e.document = pj ? 'CNPJ inválido' : 'CPF inválido';
    if (pj && p.responsible_name.trim().length < 3) e.responsible_name = 'Obrigatório';
    if (pj && !isCPF(p.responsible_document)) e.responsible_document = 'CPF inválido';
    if (!pj) { const age = p.birth_date ? (Date.now() - new Date(p.birth_date + 'T12:00:00').getTime()) / 31557600000 : 0; if (!(age >= 18 && age <= 120)) e.birth_date = 'Maior de 18 anos'; }
    if (!isEmail(p.email)) e.email = 'E-mail inválido';
    if (!normalizePhone(p.phone)) e.phone = 'WhatsApp inválido';
    if (onlyDigits(p.address_zip).length !== 8) e.address_zip = 'CEP inválido';
    for (const k of ['address_street', 'address_number', 'address_district', 'address_city']) if (!p[k].trim()) e[k] = 'Obrigatório';
    setErr(e); if (Object.keys(e).length) toast('error', 'Revise os campos destacados.');
    return !Object.keys(e).length;
  };
  const next = () => {
    if (d.step === 0 && !validPerson()) return;
    if (d.step === 1 && !items.length) return toast('error', 'Adicione pelo menos um veículo.');
    if (d.step === 1 && items.some((i) => !i.year)) return toast('error', 'Informe o ano de cada linha de veículos (veículos mais novos têm acréscimo na mensalidade).');
    if (d.step === 2 && (!mixed || !mixed.available)) return toast('error', 'Plano indisponível para essa combinação. Ajuste os veículos ou o prazo.');
    if (d.step === 3 && (d.pay ?? 'cartao') === 'boleto' && !d.due) return toast('error', 'Escolha o dia de vencimento do boleto.');
    set({ step: d.step + 1 });
  };
  const lookupCep = async (cep: string) => {
    if (onlyDigits(cep).length !== 8) return;
    try { const r = await fetch(`https://viacep.com.br/ws/${onlyDigits(cep)}/json/`).then((x) => x.json()); if (!r.erro) set({ person: { ...p, address_zip: cep, address_street: r.logradouro || p.address_street, address_district: r.bairro || p.address_district, address_city: r.localidade || p.address_city, address_state: r.uf || p.address_state } }); } catch { /* manual */ }
  };

  // Contratação: pedido do contrato + dados do cliente. Se a proteção financeira pedir aprovação (margem/frota),
  // o rascunho continua salvo e o assistente mostra o motivo e o botão para continuar depois da aprovação.
  const finish = async (id: string, status = 'not_started') => {
    try {
      if (status === 'not_started') await api('admin/act', { auth: true, body: { tenant_id: tenant!.id, quote_id: id, action: 'request_contract', term: d.term, selection: sel } });
      await api('admin/act', { auth: true, body: { tenant_id: tenant!.id, quote_id: id, action: 'submit_contract_data', person_type: d.pt, due_day: (d.pay ?? 'cartao') === 'boleto' ? d.due : null, payment_method: d.pay ?? 'cartao', adhesion_method: d.adPay ?? 'pix',
        person: { ...p, document: onlyDigits(p.document), responsible_document: onlyDigits(p.responsible_document), phone: onlyDigits(p.phone), address_zip: onlyDigits(p.address_zip), birth_date: pj ? null : p.birth_date } } });
      setHold(null); set({ quoteId: undefined }); localStorage.removeItem(key); return true;
    } catch (e: any) { setHold(e.message); return false; }
  };
  const generate = async () => {
    setBusy('gen');
    let id = quoteId;
    try {
      const body = { tenant_id: tenant!.id, customer_type: d.pt, contact_name: pj ? p.responsible_name : p.name, company_name: pj ? p.name : undefined, trade_name: pj ? p.trade_name || undefined : undefined,
        responsible_name: pj ? p.responsible_name : undefined, document: onlyDigits(p.document), whatsapp: onlyDigits(p.phone), email: p.email, city: p.address_city, term: d.term,
        items: items.map(({ category_id, quantity, year }) => ({ category_id, quantity, year: year ?? undefined })), selection: sel };
      const r = await api<{ token: string; id: string; code: string }>('admin/quote', { auth: true, body });
      id = r.id; setLink(`${location.origin}/p/${r.token}`);
      set({ quoteId: r.id }); setParams({ q: r.id });
      await api('admin/act', { auth: true, body: { tenant_id: tenant!.id, quote_id: r.id, action: 'set_plan', term: d.term, selection: sel } });
      if (await finish(r.id)) toast('success', `Orçamento ${r.code} gerado com o cadastro completo.`);
    } catch (e: any) { toast('error', e.message); }
    finally { setBusy(null); if (id) await reload(id); }
  };
  const resume = async () => { setBusy('resume'); try { if (await finish(q.id, q.contract_status)) toast('success', 'Contrato preparado.'); } finally { setBusy(null); await reload(q.id); } };
  const newLink = async () => {
    try { const r = await api<{ token: string }>('admin/link', { auth: true, body: { tenant_id: tenant!.id, quote_id: q.id } }); setLink(`${location.origin}/p/${r.token}`); return `${location.origin}/p/${r.token}`; }
    catch (e: any) { toast('error', e.message); return null; }
  };
  const contractPdf = async () => {
    const { contractTextPdf, contractCertificate } = await import('@/lib/pdf');
    const c = contract?.contract; const pv = contract?.preview;
    const doc = c ? await contractTextPdf({ company: company(tenant!.name), title: 'CONTRATO', subtitle: `Proposta ${q.code} • v${c.template_version}`, body: c.rendered_body, certificate: contractCertificate(c), watermark: c.status === 'accepted' ? undefined : 'AGUARDANDO ACEITE' })
      : await contractTextPdf({ company: company(tenant!.name), title: 'PRÉVIA DO CONTRATO', subtitle: `Proposta ${q.code} • modelo v${pv.template.version} (${pv.template.status === 'approved' ? 'aprovado' : 'rascunho'})`, body: pv.text, watermark: 'PRÉVIA — SEM VALOR',
        certificate: ['Prévia gerada com os dados reais do orçamento. Não houve aceite.', pv.template.status === 'approved' ? 'Modelo aprovado.' : 'Modelo ainda em rascunho (sem aprovação jurídica).'] });
    doc.save(`contrato-${q.code}.pdf`);
  };
  const approvePayment = async (id: string) => {
    setBusy('pay');
    const r = await supabase.rpc('staff_review_payment', { p_payment: id, p_decision: 'approved', p_bank_confirmed: bankOk, p_notes: 'Registrado no fluxo Novo cliente' });
    setBusy(null); if (r.error) return toast('error', r.error.message); toast('success', 'Pagamento registrado. Instalação liberada.'); await reload();
  };
  const schedule = async () => {
    if (!sched.date) return toast('error', 'Escolha a data.');
    setBusy('inst');
    const r = await supabase.rpc('staff_schedule_installation', { p_quote: q.id, p_date: sched.date, p_time: sched.time, p_installer: null, p_address: sched.address || null, p_notes: 'Agendado no fluxo Novo cliente' });
    setBusy(null); if (r.error) return toast('error', r.error.message); toast('success', 'Instalação agendada.'); await reload();
  };

  if (!cfg) return <div className="flex justify-center p-20"><Spinner /></div>;
  if (!can('owner') && !can('commercial')) return <Notice tone="warn">Somente proprietário e comercial cadastram clientes.</Notice>;
  const maxStep = q ? 6 : Math.max(d.step, 0);
  const adhesion = payments.find((x) => x.kind === 'adhesion');
  const monthly = payments.filter((x) => x.kind === 'monthly');
  const F = (k: string, label: string, extra: any = {}) => <Field label={label} error={err[k]}><Input value={p[k]} onChange={setP(k)} {...extra} /></Field>;

  return (
    <div className="mx-auto max-w-4xl">
      <PageHeader title="Novo cliente" subtitle={q ? `Orçamento ${q.code} — ${q.company_name || q.contact_name}` : 'Cadastre, calcule e contrate em um único fluxo. O rascunho fica salvo neste aparelho.'}
        actions={!q && <Button variant="ghost" size="sm" onClick={() => { localStorage.removeItem(key); setD({ pt: 'pf', person: { ...EMPTY }, items: [{ category_id: '', quantity: 1, premium: 0 }], term: 12, due: null, step: 0 }); }}>Limpar rascunho</Button>} />
      <Stepper step={d.step} max={maxStep} onGo={(i) => (!q || i >= 4) && set({ step: i })} />
      <Card className="p-5 sm:p-6">
        {d.step === 0 && (
          <div className="space-y-4">
            <Segmented value={d.pt} onChange={(v) => set({ pt: v })} options={[{ value: 'pf', label: 'Pessoa física' }, { value: 'pj', label: 'Pessoa jurídica' }]} />
            <div className="grid gap-4 sm:grid-cols-2">
              {F('name', pj ? 'Razão social' : 'Nome completo')}
              <Field label={pj ? 'CNPJ' : 'CPF'} error={err.document}><Input inputMode="numeric" value={maskDoc(p.document)} onChange={(e) => set({ person: { ...p, document: onlyDigits(e.target.value) } })} /></Field>
              {pj && F('trade_name', 'Nome fantasia (opcional)')}
              {pj && F('responsible_name', 'Responsável legal')}
              {pj && <Field label="CPF do responsável" error={err.responsible_document}><Input inputMode="numeric" value={maskDoc(p.responsible_document)} onChange={(e) => set({ person: { ...p, responsible_document: onlyDigits(e.target.value) } })} /></Field>}
              {!pj && F('birth_date', 'Data de nascimento', { type: 'date' })}
              <Field label="WhatsApp" error={err.phone}><Input inputMode="tel" value={maskPhone(p.phone)} onChange={(e) => set({ person: { ...p, phone: onlyDigits(e.target.value) } })} /></Field>
              {F('email', 'E-mail', { type: 'email' })}
            </div>
            <p className="pt-2 text-xs font-semibold uppercase tracking-wider text-ink-400">Endereço</p>
            <div className="grid gap-4 sm:grid-cols-4">
              <Field label="CEP" error={err.address_zip}><Input inputMode="numeric" value={p.address_zip} onChange={setP('address_zip')} onBlur={(e) => lookupCep(e.target.value)} /></Field>
              <div className="sm:col-span-3">{F('address_street', 'Rua')}</div>
              {F('address_number', 'Número')}{F('address_complement', 'Complemento')}{F('address_district', 'Bairro')}
              <div className="grid grid-cols-[1fr_70px] gap-2">{F('address_city', 'Cidade')}{F('address_state', 'UF', { maxLength: 2 })}</div>
            </div>
          </div>
        )}
        {d.step === 1 && (
          <div className="space-y-3">
            {d.items.map((it, i) => (
              <div key={i} className="grid grid-cols-[1fr_88px_80px_40px] items-end gap-2">
                <Field label={i === 0 ? 'Categoria' : undefined}><Select value={it.category_id} onChange={(e) => set({ items: d.items.map((x, k) => (k === i ? { ...x, category_id: e.target.value, premium: 0 } : x)) })}>
                  <option value="">Escolha…</option>{cats.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</Select></Field>
                <Field label={i === 0 ? 'Quantidade' : undefined}><Input type="number" min={1} value={it.quantity} onChange={(e) => set({ items: d.items.map((x, k) => (k === i ? { ...x, quantity: Math.max(1, Math.trunc(Number(e.target.value) || 1)), premium: Math.min(x.premium, Math.max(1, Math.trunc(Number(e.target.value) || 1))) } : x)) })} /></Field>
                <Field label={i === 0 ? 'Ano' : undefined}><Select value={it.year ?? ''} onChange={(e) => set({ items: d.items.map((x, k) => (k === i ? { ...x, year: e.target.value ? Number(e.target.value) : null } : x)) })}>
                  <option value="">—</option>{YEARS.map((y) => <option key={y} value={y}>{y}</option>)}</Select></Field>
                <button type="button" aria-label="Remover" className="mb-1 grid h-11 place-items-center rounded-xl text-ink-400 hover:bg-white/5 hover:text-white" onClick={() => set({ items: d.items.length > 1 ? d.items.filter((_, k) => k !== i) : d.items })}><Trash2 className="size-4" /></button>
              </div>
            ))}
            <Button variant="dark" size="sm" onClick={() => set({ items: [...d.items, { category_id: '', quantity: 1, premium: 0 }] })} icon={<Plus className="size-4" />}>Adicionar veículo</Button>
            <p className="text-xs text-ink-400">Veículos com até 5 anos de uso têm acréscimo na mensalidade; para frota com anos diferentes, use uma linha por ano. Placa, modelo e cor de cada veículo são informados depois do pagamento, na ficha do veículo. Frotas grandes: use "Importar frota" em Veículos.</p>
          </div>
        )}
        {d.step === 2 && (
          <div className="space-y-5">
            <Segmented value={d.term} onChange={(v) => set({ term: v })} options={(cfg.rules.allowed_terms ?? [12, 24]).map((t) => ({ value: t, label: `${t} meses` }))} />
            {busy === 'prices' && !prices ? <Spinner /> : items.map((it, k) => {
              const c = cats.find((x) => x.id === it.category_id)!;
              const lineE = prices?.result?.tiers.essencial.lines.find((l: any) => l.key === `i${k}`); const lineP = prices?.result?.tiers.premium.lines.find((l: any) => l.key === `i${k}`);
              const canPrem = c?.premium_enabled && lineP?.appliedTier === 'premium';
              const idx = d.items.indexOf(it);
              const setPrem = (n: number) => set({ items: d.items.map((x, j) => (j === idx ? { ...x, premium: Math.max(0, Math.min(x.quantity, n)) } : x)) });
              return (
                <div key={k} className="flex flex-wrap items-center gap-3 rounded-xl border border-white/10 p-3">
                  <div className="min-w-40 flex-1"><p className="font-semibold">{it.quantity}× {c?.name}</p>
                    <p className="text-xs text-ink-400">Essencial {lineE ? fmtBRL(lineE.unitMonthly) : '—'}/mês{canPrem && ` · Premium + guincho ${fmtBRL(lineP.unitMonthly)}/mês`}</p></div>
                  {!canPrem ? <span className="text-xs text-ink-400">Somente Essencial</span> : it.quantity === 1
                    ? <Segmented value={it.premium ? 'p' : 'e'} onChange={(v) => setPrem(v === 'p' ? 1 : 0)} options={[{ value: 'e', label: 'Essencial' }, { value: 'p', label: 'Premium' }]} />
                    : <div className="flex items-center gap-2 text-sm"><span className="text-ink-400">Premium:</span><Button size="sm" variant="dark" onClick={() => setPrem(it.premium - 1)}>−</Button><span className="w-8 text-center font-semibold">{it.premium}</span><Button size="sm" variant="dark" onClick={() => setPrem(it.premium + 1)}>+</Button><span className="text-ink-400">de {it.quantity}</span></div>}
                </div>
              );
            })}
            {mixed && (
              <div className="grid gap-3 rounded-2xl bg-white/[0.03] p-4 sm:grid-cols-4">
                <div><p className="text-xs text-ink-400">Adesão</p><p className="text-lg font-bold">{fmtBRL(mixed.adhesion)}</p></div>
                <div><p className="text-xs text-ink-400">Mensalidade</p><p className="text-lg font-bold text-gold-300">{fmtBRL(mixed.monthly)}</p></div>
                <div><p className="text-xs text-ink-400">Economia no período</p><p className="text-lg font-bold">{fmtBRL(Math.max(0, mixed.contractSavings))}</p></div>
                <div><p className="text-xs text-ink-400">Total ({d.term} meses)</p><p className="text-lg font-bold">{fmtBRL(mixed.contractTotal)}</p></div>
                {!mixed.available && <Notice tone="warn" className="sm:col-span-4">Combinação indisponível ({mixed.reason}). Ajuste os veículos, os planos ou o prazo.</Notice>}
                <p className="text-xs text-ink-400 sm:col-span-4">1ª mensalidade grátis por veículo ativado. Valores confirmados pelo servidor ao gerar o orçamento.</p>
              </div>
            )}
          </div>
        )}
        {d.step === 3 && (
          <div className="space-y-4">
            <p className="text-sm text-ink-300">Adesão (cobrança única, independente das mensalidades)</p>
            <Segmented value={d.adPay ?? 'pix'} onChange={(v) => set({ adPay: v as PayMethod })} options={PAY_METHODS.map((m) => ({ value: m, label: ADHESION_LABEL[m] }))} />
            <p className="text-sm text-ink-300">Mensalidades</p>
            <Segmented value={d.pay ?? 'cartao'} onChange={(v) => set({ pay: v as PayMethod })} options={PAY_METHODS.map((m) => ({ value: m, label: PAY_LABEL[m] }))} />
            <p className="text-xs text-ink-400">O valor final de cada forma (ex.: boleto) é recalculado pelo sistema na contratação.</p>
            {(d.pay ?? 'cartao') === 'boleto' ? <>
              <p className="text-sm text-ink-300">Dia de vencimento do boleto</p>
              <div className="flex flex-wrap gap-2">{DUE_DAYS.map((x) => <Button key={x} variant={d.due === x ? 'gold' : 'dark'} onClick={() => set({ due: x })}>Dia {x}</Button>)}</div>
            </> : (d.pay ?? 'cartao') === 'cartao' ? <p className="text-sm text-ink-300">Cartão parcelado: após a adesão confirmada, o cliente autoriza {Math.max(1, d.term - 1)}x da mensalidade de uma vez (limite total comprometido). A 1ª mensalidade é grátis.</p>
            : <p className="text-sm text-ink-300">Vencimento automático: todo mês, no dia da ativação de cada veículo (regra em Financeiro → Formas de pagamento).</p>}
            <div className="rounded-xl bg-white/[0.03] p-4 text-sm">
              <p className="font-semibold">{p.name}</p><p className="text-ink-400">{pj ? 'CNPJ' : 'CPF'} {maskDoc(p.document)} · {p.address_city}/{p.address_state}</p>
              <p className="mt-2">{items.reduce((s, i) => s + i.quantity, 0)} veículo(s), {items.reduce((s, i) => s + i.premium, 0)} Premium · {d.term} meses{mixed && ` · ${fmtBRL(mixed.monthly)}/mês`}</p>
            </div>
          </div>
        )}
        {d.step === 4 && (!q ? (
          <div className="space-y-4 text-center">
            <p className="text-ink-300">Tudo pronto. Gerar o orçamento grava o cadastro do cliente e prepara o contrato.</p>
            <Button size="lg" loading={busy === 'gen'} onClick={generate}>Gerar orçamento e contrato</Button>
          </div>
        ) : (
          <div className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-3">
              <div><p className="text-xs text-ink-400">Adesão</p><p className="text-lg font-bold">{fmtBRL(q.adhesion_total_cents ?? 0)}</p></div>
              <div><p className="text-xs text-ink-400">Mensalidade</p><p className="text-lg font-bold text-gold-300">{fmtBRL(q.monthly_total_cents ?? 0)}</p></div>
              <div><p className="text-xs text-ink-400">Total do contrato</p><p className="text-lg font-bold">{fmtBRL(q.contract_total_cents ?? 0)}</p></div>
            </div>
            {['not_started', 'data_pending'].includes(q.contract_status) && (
              <Notice tone="warn" title="Contrato ainda não preparado">
                <p>{hold ?? 'Faltam o pedido de contratação e os dados do cliente.'}</p>
                <p className="mt-1 text-xs text-ink-300">Se for aprovação de margem ou de frota, o proprietário aprova em "Abrir orçamento" e depois clica em Continuar contratação. O rascunho fica salvo.</p>
                <div className="mt-3 flex flex-wrap gap-2"><Button size="sm" loading={busy === 'resume'} onClick={resume}>Continuar contratação</Button>
                  <Button size="sm" variant="dark" onClick={() => nav(`/admin/orcamentos/${q.id}`)}>Abrir orçamento</Button></div>
              </Notice>)}
            {contract?.error && !['not_started', 'data_pending'].includes(q.contract_status) && <Notice tone="warn">{contract.error}</Notice>}
            {contract?.contract ? <Notice tone={contract.contract.status === 'accepted' ? 'success' : 'info'} title={contract.contract.status === 'accepted' ? 'Contrato aceito pelo cliente' : 'Contrato gerado — aguardando aceite do cliente'}>Código de validação {contract.contract.validation_code}. O aceite é feito pelo próprio cliente, no link da proposta.</Notice>
              : contract?.preview && <Notice tone="warn" title="Prévia do contrato">Modelo v{contract.preview.template.version} {contract.preview.template.status === 'approved' ? 'aprovado' : 'em rascunho, sem aprovação jurídica'}. O contrato definitivo só é emitido com um modelo aprovado.{contract.preview.required_missing.length > 0 && ` Campos ausentes: ${contract.preview.required_missing.join(', ')}.`}</Notice>}
            <div className="flex flex-wrap gap-2">
              {(contract?.contract || contract?.preview) && <Button variant="dark" onClick={contractPdf} icon={<FileDown className="size-4" />}>PDF do contrato</Button>}
              <Button variant="dark" onClick={async () => { const l = link ?? await newLink(); if (l) { await navigator.clipboard?.writeText(l).catch(() => {}); toast('success', 'Link copiado.'); } }} icon={<Copy className="size-4" />}>Copiar link do cliente</Button>
              <Button variant="dark" onClick={async () => { const l = link ?? await newLink(); if (l) window.open(`https://wa.me/55${onlyDigits(q.whatsapp)}?text=${encodeURIComponent(`Olá! Segue sua proposta Rastrek ${q.code}: ${l}`)}`, '_blank'); }} icon={<MessageCircle className="size-4" />}>Enviar pelo WhatsApp</Button>
              <Button variant="ghost" onClick={() => nav(`/admin/orcamentos/${q.id}`)}>Abrir orçamento</Button>
            </div>
          </div>
        ))}
        {d.step === 5 && q && (
          <div className="space-y-4">
            {q.contract_status !== 'accepted' ? <Notice tone="info">O pagamento da adesão é liberado depois que o cliente aceitar o contrato pelo link.</Notice>
              : !adhesion ? <Notice tone="warn">Cobrança da adesão ainda não gerada.</Notice>
                : adhesion.status === 'approved' ? <Notice tone="success" title="Adesão paga">{fmtBRL(adhesion.amount_cents)} confirmados.</Notice> : (
                  <div className="space-y-3">
                    <p className="text-sm">Adesão: <b>{fmtBRL(adhesion.amount_cents)}</b> — situação: {statusText('payment_status', adhesion.status)}</p>
                    <label className="flex items-start gap-2 text-sm"><input type="checkbox" className="mt-1" checked={bankOk} onChange={(e) => setBankOk(e.target.checked)} />Confirmo que o valor entrou na conta bancária da empresa.</label>
                    <Button variant="success" disabled={!bankOk} loading={busy === 'pay'} onClick={() => approvePayment(adhesion.id)}>Registrar pagamento</Button>
                  </div>
                )}
            {monthly.length > 0 && <p className="text-xs text-ink-400">{monthly.length} mensalidade(s) geradas por veículo ativado; a 1ª de cada veículo é gratuita.</p>}
          </div>
        )}
        {d.step === 6 && q && (
          <div className="space-y-4">
            {q.payment_status !== 'approved' ? <Notice tone="info">A instalação é liberada após o pagamento da adesão.</Notice> : inst?.status === 'scheduled' || inst?.status === 'done' ? (
              <Notice tone="success" title={inst.status === 'done' ? 'Instalação concluída — cliente ativo' : 'Instalação agendada'}>{inst.scheduled_date ? `${new Date(inst.scheduled_date + 'T12:00:00').toLocaleDateString('pt-BR')} ${inst.scheduled_time ?? ''}` : ''} · acompanhe a ativação em Operacional › Instalações.</Notice>
            ) : (
              <div className="grid gap-3 sm:grid-cols-3">
                <Field label="Data"><Input type="date" value={sched.date} onChange={(e) => setSched({ ...sched, date: e.target.value })} /></Field>
                <Field label="Horário"><Input type="time" value={sched.time} onChange={(e) => setSched({ ...sched, time: e.target.value })} /></Field>
                <Field label="Posto / endereço (opcional)"><Input value={sched.address} onChange={(e) => setSched({ ...sched, address: e.target.value })} /></Field>
                <Button className="sm:col-span-3" loading={busy === 'inst'} onClick={schedule}>Agendar instalação</Button>
              </div>
            )}
            <Button variant="ghost" onClick={() => nav('/admin/instalacoes')}>Ir para Instalações</Button>
          </div>
        )}
      </Card>
      {d.step < 4 && (
        <div className="mt-4 flex justify-between">
          <Button variant="ghost" disabled={d.step === 0} onClick={() => set({ step: d.step - 1 })}>Voltar</Button>
          <Button onClick={next}>Continuar</Button>
        </div>
      )}
      {q && d.step >= 4 && <div className="mt-4 flex justify-end"><Button variant="ghost" onClick={() => reload()}>Atualizar situação</Button></div>}
    </div>
  );
}
