import { useEffect, useMemo, useState } from 'react';
import { CreditCard, Barcode, QrCode, Plus, Trash2, PlayCircle } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { api } from '@/lib/api';
import { Button, Checkbox, Field, Input, Modal, Notice, Segmented, Select, Badge, Spinner, useToast } from '@/components/ui';
import { fmtBRL } from '@/shared/money';
import { priceQuote, vehicleMonthlyCost, pctOf, type Tier } from '@/shared/pricing';
import { normalizePaymentSettings, feeFor, PAY_METHODS, PAY_LABEL, PAY_SHORT, BRAND_LABEL, type PaymentSettings, type PayMethod, type MethodPriceRule } from '@/shared/payments';
import { DataTable, PageHeader, Stat, StatusBadge, fmtDate, type Col } from '../components';
import { useAdmin, useData } from '../ctx';
import { loadPricingCfg } from '../pricingCfg';

const ICON = { cartao: CreditCard, boleto: Barcode, pix: QrCode } as const;
const DUE = [1, 5, 10, 15, 20, 25, 30];
const SUB_STATUS: Record<string, [string, 'green' | 'amber' | 'red' | 'gray']> = { active: ['Ativa', 'green'], pending: ['Aguardando cartão', 'amber'], past_due: ['Em atraso', 'red'], cancelled: ['Cancelada', 'gray'] };
const today = () => new Date(Date.now() - 3 * 3600000).toISOString().slice(0, 10);
const money = (v: string) => Math.round(Number(v.replace(/\./g, '').replace(',', '.')) * 100) || 0;
const centsTxt = (c: number) => (c / 100).toFixed(2).replace('.', ',');

export default function PaymentMethods() {
  const { tenant, can } = useAdmin(); const toast = useToast();
  const owner = can('owner');
  const [ps, setPs] = useState<PaymentSettings | null>(null); const [dueDays, setDueDays] = useState<number[]>([]);
  const [isDemo, setIsDemo] = useState(false); const [saving, setSaving] = useState(false);
  const [month, setMonth] = useState(today().slice(0, 7)); const [tab, setTab] = useState<'assinaturas' | 'recusados' | 'vencidos' | 'boletos'>('vencidos');
  const [asOf, setAsOf] = useState(today()); const [running, setRunning] = useState(false); const [boleto, setBoleto] = useState<any>(null);

  const base = useData(() => supabase.from('tenant_settings').select('payment_settings,due_days').eq('tenant_id', tenant!.id).single(), [tenant?.id]);
  const cats = useData(() => supabase.from('vehicle_categories').select('id,name,premium_enabled,active,pricing_mode,sort').eq('tenant_id', tenant!.id).order('sort'), [tenant?.id]);
  const pays = useData(() => supabase.from('payments').select('id,quote_id,kind,installment,amount_cents,status,method,due_date,approved_at,simulated,attempts,last_attempt_status,last_attempt_reason,next_retry_at,boleto_line,pix_payload,dunning_stage,quote:quotes(code,contact_name,company_name)')
    .eq('tenant_id', tenant!.id).limit(10000), [tenant?.id]);
  const subs = useData(() => supabase.from('payment_subscriptions').select('id,quote_id,method,status,provider,card_brand,card_last4,card_exp_month,card_exp_year,failed_count,last_failure_reason,authorized_at,simulated,quote:quotes(code,contact_name,company_name,monthly_total_cents)')
    .eq('tenant_id', tenant!.id).order('created_at', { ascending: false }).limit(2000), [tenant?.id]);
  const vehicles = useData(() => supabase.from('vehicles').select('id,category_id,tier,status').eq('tenant_id', tenant!.id).eq('status', 'active').limit(20000), [tenant?.id]);
  const [pc, setPc] = useState<Awaited<ReturnType<typeof loadPricingCfg>>>(null);
  useEffect(() => { if (tenant && can('owner', 'financial')) loadPricingCfg(tenant.id).then(setPc); }, [tenant?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { supabase.from('tenants').select('is_demo').eq('id', tenant!.id).maybeSingle().then((r) => setIsDemo(!!(r.data as any)?.is_demo)); }, [tenant?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { const d: any = base.data; if (d) { setPs(normalizePaymentSettings(d.payment_settings)); setDueDays(d.due_days ?? DUE); } }, [base.data]);

  const allPays = (pays.data as any[]) ?? []; const allSubs = (subs.data as any[]) ?? []; const catList = ((cats.data as any[]) ?? []).filter((c) => c.active);
  const real = allPays.filter((p) => isDemo || !p.simulated); // nunca mistura simulação com receita real
  const ind = useMemo(() => {
    if (!ps) return null;
    const inMonth = real.filter((p) => p.status === 'approved' && (p.approved_at ?? '').slice(0, 7) === month);
    const gross = inMonth.reduce((s, p) => s + Number(p.amount_cents), 0);
    const fees = inMonth.reduce((s, p) => s + feeFor(ps, p.method, Number(p.amount_cents)), 0);
    const c = pc?.cfg; const vs = (vehicles.data as any[]) ?? [];
    const op = c ? vs.reduce((s, v) => s + vehicleMonthlyCost(c, v.category_id, (v.tier ?? 'essencial') as Tier), 0) : 0;
    const pct = c ? pctOf(gross, c.costs.tax_bp + c.costs.commission_bp + c.costs.reserve_bp + (c.costs.default_bp ?? 0)) : 0;
    const costs = op + pct; const net = gross - fees - costs;
    const now = today();
    return { gross, fees, costs, net, margin: gross > 0 ? net / gross : null,
      active: allSubs.filter((s) => s.status === 'active').length,
      approved: inMonth.length,
      declined: real.filter((p) => p.status === 'awaiting' && p.last_attempt_status === 'declined').length,
      overdue: real.filter((p) => p.status === 'awaiting' && p.kind === 'monthly' && p.due_date && p.due_date.slice(0, 10) < now).length };
  }, [ps, real, month, pc, vehicles.data, allSubs]);

  // Prévia: mensalidade final de cada categoria por forma de pagamento, com o rascunho atual (antes de salvar).
  const preview = useMemo(() => {
    if (!pc || !ps) return [];
    const term = pc.cfg.allowedTerms.includes(24) ? 24 : pc.cfg.allowedTerms[0];
    const cfg = { ...pc.cfg, paymentRules: ps.rules.filter((r) => ps.methods[r.method].enabled) };
    return catList.filter((c) => c.pricing_mode === 'auto').flatMap((c) => (['essencial', 'premium'] as Tier[]).filter((t) => t === 'essencial' || c.premium_enabled).map((tier) => {
      const row: Record<string, any> = { name: `${c.name} — ${tier === 'premium' ? 'Premium' : 'Essencial'}` };
      for (const m of PAY_METHODS) {
        const r = priceQuote(cfg, { items: [{ key: 'x', category_id: c.id, quantity: 1, year: 2000 }], channel: 'conventional', term, payMethod: m });
        const tr = r.tiers[tier]; row[m] = tr.lines[0]?.appliedTier === tier ? tr.lines[0].unitMonthly : null;
      }
      return row;
    })).map((r) => ({ ...r, term }) as Record<string, any>);
  }, [pc, ps, catList]);

  if (!ps || !tenant) return <Spinner />;
  const upd = (p: Partial<PaymentSettings>) => setPs({ ...ps, ...p });
  const updM = (m: PayMethod, p: Partial<PaymentSettings['methods'][PayMethod]>) => upd({ methods: { ...ps.methods, [m]: { ...ps.methods[m], ...p } } });
  const updRule = (i: number, p: Partial<MethodPriceRule>) => upd({ rules: ps.rules.map((r, j) => (j === i ? { ...r, ...p } : r)), rules_approved: false });
  const save = async () => {
    const next = normalizePaymentSettings(ps);
    if (!dueDays.length) return toast('error', 'Mantenha ao menos um dia de vencimento.');
    setSaving(true);
    const r = await supabase.from('tenant_settings').update({ payment_settings: next, due_days: [...dueDays].sort((a, b) => a - b) }).eq('tenant_id', tenant.id);
    setSaving(false);
    if (r.error) return toast('error', r.error.message);
    toast('success', 'Formas de pagamento salvas. Novas propostas já usam estas regras; contratos assinados não mudam.'); base.reload();
  };
  const run = async () => {
    setRunning(true);
    try {
      const r = await api<any>('admin/billing/run', { auth: true, body: { tenant_id: tenant.id, as_of: asOf } });
      toast(r.declined ? 'error' : 'success', `Rotina de ${fmtDate(r.as_of)}: ${r.charged} cobrança(s) no cartão (${r.approved} aprovada(s), ${r.declined} recusada(s)), ${r.boletos} boleto(s) e ${r.pix ?? 0} PIX gerado(s), ${r.dunning ?? 0} aviso(s) de inadimplência.`);
      pays.reload(); subs.reload();
    } catch (e: any) { toast('error', e.message); } finally { setRunning(false); }
  };
  const payBoleto = async () => {
    try { await api('admin/billing/boleto-paid', { auth: true, body: { tenant_id: tenant.id, payment_id: boleto.id } }); toast('success', 'Pagamento confirmado pelo aviso simulado do banco.'); setBoleto(null); pays.reload(); }
    catch (e: any) { toast('error', e.message); }
  };

  const name = (r: any) => r.quote?.company_name || r.quote?.contact_name;
  const payCols: Col<any>[] = [
    { key: 'code', label: 'Proposta', value: (r) => r.quote?.code, render: (r) => <span className="font-mono text-xs">{r.quote?.code}</span> },
    { key: 'name', label: 'Cliente', value: name },
    { key: 'kind', label: 'Parcela', value: (r) => (r.kind === 'adhesion' ? 'Adesão' : `Mensalidade ${r.installment}`) },
    { key: 'method', label: 'Forma', value: (r) => PAY_SHORT[r.method as PayMethod] ?? r.method },
    { key: 'due_date', label: 'Vencimento', value: (r) => r.due_date ?? '', render: (r) => fmtDate(r.due_date) },
    { key: 'amount_cents', label: 'Valor', value: (r) => Number(r.amount_cents), render: (r) => fmtBRL(r.amount_cents) },
    { key: 'att', label: 'Tentativas', value: (r) => r.attempts ?? 0, render: (r) => <span>{r.attempts ?? 0}{r.next_retry_at && <span className="block text-xs text-ink-400">nova em {fmtDate(r.next_retry_at)}</span>}{r.last_attempt_reason && <span className="block text-xs text-red-300">{r.last_attempt_reason}</span>}</span> },
    { key: 'status', label: 'Status', value: (r) => r.status, render: (r) => <span className="flex items-center gap-1.5"><StatusBadge group="payment_status" value={r.status} />{r.simulated && <Badge tone="blue">simulação</Badge>}</span> },
  ];
  const subCols: Col<any>[] = [
    { key: 'code', label: 'Proposta', value: (r) => r.quote?.code, render: (r) => <span className="font-mono text-xs">{r.quote?.code}</span> },
    { key: 'name', label: 'Cliente', value: name },
    { key: 'card', label: 'Cartão', value: (r) => `${BRAND_LABEL[r.card_brand] ?? ''} ${r.card_last4 ?? ''}`, render: (r) => r.card_last4 ? <span>{BRAND_LABEL[r.card_brand] ?? 'Cartão'} •••• {r.card_last4}<span className="block text-xs text-ink-400">validade {String(r.card_exp_month).padStart(2, '0')}/{String(r.card_exp_year).slice(-2)}</span></span> : '—' },
    { key: 'monthly', label: 'Mensalidade', value: (r) => Number(r.quote?.monthly_total_cents ?? 0), render: (r) => fmtBRL(r.quote?.monthly_total_cents ?? 0) },
    { key: 'failed', label: 'Recusas', value: (r) => r.failed_count, render: (r) => <span>{r.failed_count}{r.last_failure_reason && <span className="block text-xs text-ink-400">{r.last_failure_reason}</span>}</span> },
    { key: 'status', label: 'Situação', value: (r) => SUB_STATUS[r.status]?.[0] ?? r.status, render: (r) => <span className="flex items-center gap-1.5"><Badge tone={SUB_STATUS[r.status]?.[1] ?? 'gray'}>{SUB_STATUS[r.status]?.[0] ?? r.status}</Badge>{r.simulated && <Badge tone="blue">simulação</Badge>}</span> },
  ];
  const now = today();
  const rows = tab === 'recusados' ? real.filter((p) => p.status === 'awaiting' && p.last_attempt_status === 'declined')
    : tab === 'vencidos' ? real.filter((p) => p.status === 'awaiting' && p.kind === 'monthly' && p.due_date && p.due_date.slice(0, 10) < now)
    : real.filter((p) => p.status === 'awaiting' && (p.boleto_line || p.pix_payload));

  return (
    <div>
      <PageHeader title="Formas de pagamento" subtitle="Cartão de crédito recorrente, boleto e PIX. Integração com o Banco Efí preparada, ainda não conectada." />
      {isDemo && <Notice tone="info" className="mb-4" title="Empresa de demonstração">Cobranças, recusas e confirmações desta empresa são simuladas e não movimentam dinheiro.</Notice>}

      <div className="mb-3 flex flex-wrap items-end justify-between gap-3">
        <h2 className="text-lg font-semibold">Resultado do mês</h2>
        <Field label="Mês"><Input type="month" value={month} onChange={(e) => setMonth(e.target.value)} className="w-44" /></Field>
      </div>
      {ind && <>
        <div className="mb-3 grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
          <Stat label="Receita bruta" value={fmtBRL(ind.gross)} hint="pagamentos aprovados no mês" tone="gold" />
          <Stat label="Taxas financeiras" value={fmtBRL(ind.fees)} hint="pelas taxas cadastradas abaixo" />
          <Stat label="Custos" value={fmtBRL(ind.costs)} hint="operação dos veículos ativos + impostos/comissões" />
          <Stat label="Receita líquida" value={fmtBRL(ind.net)} tone={ind.net >= 0 ? 'green' : 'amber'} />
          <Stat label="Margem" value={ind.margin == null ? '—' : `${(ind.margin * 100).toFixed(1).replace('.', ',')}%`} tone={ind.margin != null && ind.margin >= 0 ? 'green' : 'amber'} />
        </div>
        <div className="mb-8 grid gap-4 sm:grid-cols-4">
          <Stat label="Assinaturas ativas" value={ind.active} tone="green" />
          <Stat label="Pagamentos aprovados" value={ind.approved} hint="no mês" />
          <Stat label="Recusados" value={ind.declined} hint="aguardando nova tentativa ou novo cartão" tone="amber" />
          <Stat label="Vencidos" value={ind.overdue} tone="amber" />
        </div>
      </>}

      <h2 className="mb-3 text-lg font-semibold">Modalidades</h2>
      <div className="mb-8 grid gap-4 lg:grid-cols-3">
        {PAY_METHODS.map((m) => {
          const I = ICON[m]; const mc = ps.methods[m];
          return (
            <div key={m} className="rounded-2xl border border-white/10 bg-ink-900 p-5">
              <div className="flex items-center gap-3">
                <I className="size-5 text-gold-400" /><p className="flex-1 font-semibold">{PAY_LABEL[m]}</p>
                {ps.preferred === m && <Badge tone="gold">Preferencial</Badge>}
              </div>
              <div className="mt-4 space-y-3">
                <Checkbox checked={mc.enabled} onChange={(v) => updM(m, { enabled: v })}>Oferecer ao cliente</Checkbox>
                <Checkbox checked={ps.preferred === m} onChange={(v) => v && mc.enabled && upd({ preferred: m })}>Opção preferencial (aparece primeiro)</Checkbox>
                <div className="grid grid-cols-2 gap-3">
                  <Field label="Taxa (%)"><Input inputMode="decimal" value={(mc.fee_bp / 100).toString().replace('.', ',')} onChange={(e) => updM(m, { fee_bp: Math.round(Number(e.target.value.replace(',', '.')) * 100) || 0 })} /></Field>
                  <Field label="Taxa fixa (R$)"><Input inputMode="decimal" value={centsTxt(mc.fee_fixed_cents)} onChange={(e) => updM(m, { fee_fixed_cents: money(e.target.value) })} /></Field>
                </div>
              </div>
            </div>
          );
        })}
      </div>
      <Notice tone="warn" className="-mt-4 mb-8">Taxas em branco (0) até você conferir as condições do contrato com o Banco Efí. Elas entram somente no cálculo de receita líquida e margem.</Notice>

      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-lg font-semibold">Preço por modalidade</h2>
        <Button size="sm" variant="dark" icon={<Plus className="size-4" />} onClick={() => upd({ rules: [...ps.rules, { method: 'boleto', category_id: null, tier: null, kind: 'fixed', value: 0 }], rules_approved: false })}>Nova regra</Button>
      </div>
      {!ps.rules_approved && ps.rules.length > 0 && (
        <Notice tone="warn" className="mb-3" title="Regra aguardando sua aprovação">A diferença de R$ 5,00 no boleto é um parâmetro inicial de demonstração.{owner && <Checkbox className="mt-2" checked={ps.rules_approved} onChange={(v) => upd({ rules_approved: v })}>Aprovo as regras de preço por modalidade abaixo</Checkbox>}</Notice>
      )}
      <div className="mb-4 space-y-2">
        {ps.rules.map((r, i) => (
          <div key={i} className="grid grid-cols-2 items-end gap-2 rounded-2xl border border-white/10 bg-ink-900 p-3 sm:grid-cols-[1fr_1fr_1fr_120px_120px_44px]">
            <Field label="Modalidade"><Select value={r.method} onChange={(e) => updRule(i, { method: e.target.value as PayMethod })}>{PAY_METHODS.map((m) => <option key={m} value={m}>{PAY_SHORT[m]}</option>)}</Select></Field>
            <Field label="Categoria"><Select value={r.category_id ?? ''} onChange={(e) => updRule(i, { category_id: e.target.value || null })}><option value="">Todas</option>{catList.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</Select></Field>
            <Field label="Plano"><Select value={r.tier ?? ''} onChange={(e) => updRule(i, { tier: (e.target.value || null) as any })}><option value="">Todos</option><option value="essencial">Essencial</option><option value="premium">Premium</option></Select></Field>
            <Field label="Tipo"><Select value={r.kind} onChange={(e) => updRule(i, { kind: e.target.value as any, value: 0 })}><option value="fixed">Valor (R$)</option><option value="percent">Percentual (%)</option></Select></Field>
            <Field label={r.kind === 'fixed' ? 'R$ por mês' : '% da mensalidade'}><Input inputMode="decimal" value={r.kind === 'fixed' ? centsTxt(r.value) : (r.value / 100).toString().replace('.', ',')}
              onChange={(e) => updRule(i, { value: r.kind === 'fixed' ? money(e.target.value) : Math.round(Number(e.target.value.replace(',', '.')) * 100) || 0 })} /></Field>
            <Button variant="dark" aria-label="Remover regra" onClick={() => upd({ rules: ps.rules.filter((_, j) => j !== i) })}><Trash2 className="size-4" /></Button>
          </div>
        ))}
        {!ps.rules.length && <p className="text-sm text-ink-400">Sem diferença de preço entre as modalidades.</p>}
      </div>
      {preview.length > 0 && (
        <div className="mb-8 overflow-x-auto rounded-2xl border border-white/10">
          <table className="w-full text-sm">
            <thead className="bg-ink-850 text-left text-xs text-ink-400"><tr><th className="px-4 py-2">Mensalidade final ({preview[0].term} meses, veículo sem acréscimo por ano)</th>{PAY_METHODS.filter((m) => ps.methods[m].enabled).map((m) => <th key={m} className="px-4 py-2 text-right">{PAY_SHORT[m]}</th>)}</tr></thead>
            <tbody>{preview.map((r) => <tr key={r.name} className="border-t border-white/5"><td className="px-4 py-2">{r.name}</td>{PAY_METHODS.filter((m) => ps.methods[m].enabled).map((m) => <td key={m} className="px-4 py-2 text-right font-semibold">{r[m] != null ? fmtBRL(r[m]) : '—'}</td>)}</tr>)}</tbody>
          </table>
        </div>
      )}

      <h2 className="mb-3 text-lg font-semibold">Vencimentos e cobrança</h2>
      <div className="mb-4 grid gap-4 rounded-2xl border border-white/10 bg-ink-900 p-5 lg:grid-cols-4">
        <Field label="Dias de vencimento oferecidos"><div className="flex flex-wrap gap-2">{DUE.map((d) => <button key={d} type="button" aria-pressed={dueDays.includes(d)} onClick={() => setDueDays(dueDays.includes(d) ? dueDays.filter((x) => x !== d) : [...dueDays, d])} className={`h-10 min-w-12 rounded-xl border px-3 text-sm font-semibold ${dueDays.includes(d) ? 'border-gold-500 bg-gold-500 text-black' : 'border-white/10 bg-ink-850'}`}>{String(d).padStart(2, '0')}</button>)}</div></Field>
        <Field label="Boleto emitido (dias antes)"><Input type="number" min={1} max={30} value={ps.boleto_days_before} onChange={(e) => upd({ boleto_days_before: Number(e.target.value) })} className="w-28" /></Field>
        <Field label="Tentativas no cartão"><Input type="number" min={1} max={10} value={ps.retry.max_attempts} onChange={(e) => upd({ retry: { ...ps.retry, max_attempts: Number(e.target.value) } })} className="w-28" /></Field>
        <Field label="Intervalo (dias)"><Input type="number" min={1} max={30} value={ps.retry.interval_days} onChange={(e) => upd({ retry: { ...ps.retry, interval_days: Number(e.target.value) } })} className="w-28" /></Field>
        <Field label="Vencimento no cartão e PIX" hint="O dia só é escolhido pelo cliente no boleto."><Select value={ps.auto_due_day ?? ''} onChange={(e) => upd({ auto_due_day: e.target.value ? Number(e.target.value) : null })} className="w-56">
          <option value="">Dia da ativação de cada veículo</option>{DUE.filter((d) => d <= 28).map((d) => <option key={d} value={d}>Todo dia {String(d).padStart(2, '0')}</option>)}</Select></Field>
        <Field label="Suspensão possível após (dias)" hint="Minuta, cláusula 6.2"><Input type="number" min={2} max={90} value={ps.dunning.suspend_days} onChange={(e) => upd({ dunning: { ...ps.dunning, suspend_days: Number(e.target.value) } })} className="w-28" /></Field>
        <Field label="Rescisão possível após (dias)" hint="Cláusula 6.3"><Input type="number" min={3} max={365} value={ps.dunning.rescind_days} onChange={(e) => upd({ dunning: { ...ps.dunning, rescind_days: Number(e.target.value) } })} className="w-28" /></Field>
      </div>
      {owner && <div className="mb-10 flex justify-end"><Button loading={saving} onClick={save}>Salvar formas de pagamento</Button></div>}

      <h2 className="mb-3 text-lg font-semibold">Acompanhamento</h2>
      {isDemo && (
        <div className="mb-4 flex flex-wrap items-end gap-3 rounded-2xl border border-sky-500/30 bg-sky-500/[0.06] p-4">
          <p className="w-full text-sm text-sky-200">Simulação: execute a rotina diária de cobrança como se fosse a data escolhida.</p>
          <Field label="Data da rotina"><Input type="date" value={asOf} onChange={(e) => setAsOf(e.target.value)} className="w-44" /></Field>
          <Button loading={running} onClick={run} icon={<PlayCircle className="size-4" />}>Executar cobrança do dia</Button>
        </div>
      )}
      <Segmented className="mb-4" value={tab} onChange={setTab} options={[{ value: 'assinaturas', label: `Assinaturas (${allSubs.length})` }, { value: 'recusados', label: 'Recusados' }, { value: 'vencidos', label: 'Vencidos' }, { value: 'boletos', label: 'Boletos e PIX em aberto' }]} />
      {tab === 'assinaturas'
        ? <DataTable rows={allSubs} loading={subs.loading} cols={subCols} exportName="assinaturas" searchKeys={['quote.code', 'quote.contact_name', 'quote.company_name', 'card_last4']} empty="Nenhuma assinatura no cartão ainda." />
        : <DataTable rows={rows} loading={pays.loading} cols={payCols} exportName={tab} onRow={tab === 'boletos' && isDemo ? setBoleto : undefined} searchKeys={['quote.code', 'quote.contact_name', 'quote.company_name']} empty="Nada por aqui." />}
      {boleto && (
        <Modal open onClose={() => setBoleto(null)} title={`${boleto.pix_payload ? 'PIX' : 'Boleto'} — ${boleto.quote?.code}`} footer={<Button variant="success" onClick={payBoleto}>Confirmar pagamento (simulação)</Button>}>
          <p className="text-sm text-ink-300">{boleto.kind === 'adhesion' ? 'Adesão' : `Mensalidade ${boleto.installment}`} · {fmtBRL(boleto.amount_cents)} · vence {fmtDate(boleto.due_date)}</p>
          <code className="mt-3 block break-all rounded-xl bg-ink-850 p-3 font-mono text-xs">{boleto.boleto_line ?? boleto.pix_payload}</code>
          <p className="mt-3 text-xs text-ink-400">Na integração real, esta confirmação chega automaticamente pelo aviso do banco.</p>
        </Modal>
      )}
    </div>
  );
}
