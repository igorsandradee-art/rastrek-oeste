import { useEffect, useMemo, useState } from 'react';
import { CreditCard, Barcode, QrCode, Plus, Trash2, PlayCircle } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { api } from '@/lib/api';
import { Button, Checkbox, Field, Input, Modal, Notice, Segmented, Select, Badge, Spinner, useToast } from '@/components/ui';
import { fmtBRL } from '@/shared/money';
import { priceQuote, vehicleMonthlyCost, pctOf, type Tier } from '@/shared/pricing';
import { normalizePaymentSettings, feeFor, repasseSchedule, PROVIDER_CAPS, PAY_METHODS, PAY_LABEL, PAY_SHORT, BRAND_LABEL, type PaymentSettings, type PayMethod, type MethodPriceRule } from '@/shared/payments';
import { DataTable, PageHeader, Stat, StatusBadge, fmtDate, type Col } from '../components';
import { useAdmin, useData } from '../ctx';
import { loadPricingCfg } from '../pricingCfg';

const ICON = { cartao: CreditCard, boleto: Barcode, pix: QrCode } as const;
const DUE = [1, 5, 10, 15, 20, 25, 30];
const PLAN_STATUS: Record<string, [string, 'green' | 'amber' | 'red' | 'gray']> = { authorized: ['Autorizado', 'green'], partially_refunded: ['Estorno parcial', 'amber'], refunded: ['Estornado', 'gray'], declined: ['Recusado', 'red'], insufficient_limit: ['Limite insuficiente', 'red'], error: ['Erro', 'red'] };
const today = () => new Date(Date.now() - 3 * 3600000).toISOString().slice(0, 10);
const money = (v: string) => Math.round(Number(v.replace(/\./g, '').replace(',', '.')) * 100) || 0;
const centsTxt = (c: number) => (c / 100).toFixed(2).replace('.', ',');

export default function PaymentMethods() {
  const { tenant, can } = useAdmin(); const toast = useToast();
  const owner = can('owner');
  const [ps, setPs] = useState<PaymentSettings | null>(null); const [dueDays, setDueDays] = useState<number[]>([]);
  const [isDemo, setIsDemo] = useState(false); const [saving, setSaving] = useState(false);
  const [month, setMonth] = useState(today().slice(0, 7)); const [tab, setTab] = useState<'parcelado' | 'recusados' | 'vencidos' | 'boletos'>('parcelado');
  const [asOf, setAsOf] = useState(today()); const [running, setRunning] = useState(false); const [boleto, setBoleto] = useState<any>(null); const [refund, setRefund] = useState<any>(null);

  const base = useData(() => supabase.from('tenant_settings').select('payment_settings,due_days').eq('tenant_id', tenant!.id).single(), [tenant?.id]);
  const cats = useData(() => supabase.from('vehicle_categories').select('id,name,premium_enabled,active,pricing_mode,sort').eq('tenant_id', tenant!.id).order('sort'), [tenant?.id]);
  const pays = useData(() => supabase.from('payments').select('id,quote_id,kind,installment,amount_cents,status,method,due_date,approved_at,simulated,attempts,last_attempt_status,last_attempt_reason,next_retry_at,boleto_line,pix_payload,dunning_stage,quote:quotes(code,contact_name,company_name)')
    .eq('tenant_id', tenant!.id).limit(10000), [tenant?.id]);
  const plans = useData(() => supabase.from('card_installment_plans').select('id,quote_id,status,installments,installment_cents,total_cents,fee_cents,net_cents,term_months,first_installment_days,card_brand,card_last4,authorized_at,refund_requested_cents,refunded_cents,reason,simulated,created_at,quote:quotes(code,contact_name,company_name)')
    .eq('tenant_id', tenant!.id).order('created_at', { ascending: false }).limit(5000), [tenant?.id]);
  const vehicles = useData(() => supabase.from('vehicles').select('id,category_id,tier,status').eq('tenant_id', tenant!.id).eq('status', 'active').limit(20000), [tenant?.id]);
  const [pc, setPc] = useState<Awaited<ReturnType<typeof loadPricingCfg>>>(null);
  useEffect(() => { if (tenant && can('owner', 'financial')) loadPricingCfg(tenant.id).then(setPc); }, [tenant?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { supabase.from('tenants').select('is_demo').eq('id', tenant!.id).maybeSingle().then((r) => setIsDemo(!!(r.data as any)?.is_demo)); }, [tenant?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { const d: any = base.data; if (d) { setPs(normalizePaymentSettings(d.payment_settings)); setDueDays(d.due_days ?? DUE); } }, [base.data]);

  const allPays = (pays.data as any[]) ?? []; const allPlans = (plans.data as any[]) ?? []; const catList = ((cats.data as any[]) ?? []).filter((c) => c.active);
  const real = allPays.filter((p) => isDemo || !p.simulated); // nunca mistura simulação com receita real
  const realPlans = allPlans.filter((p) => isDemo || !p.simulated);
  const livePlans = realPlans.filter((p) => ['authorized', 'partially_refunded', 'refunded'].includes(p.status));
  // Repasse previsto do parcelado (depende do provedor): parcelas líquidas por data. O valor autorizado NÃO é dinheiro em caixa.
  const sched = useMemo(() => livePlans.map((p) => ({ p, s: repasseSchedule(p) })), [livePlans]);
  const ind = useMemo(() => {
    if (!ps) return null;
    const ref = asOf; const cash = real.filter((p) => p.status === 'approved');
    const sum = (xs: any[]) => xs.reduce((s, p) => s + Number(p.amount_cents), 0);
    const adhesion = sum(cash.filter((p) => p.kind === 'adhesion'));
    const monthlyCash = sum(cash.filter((p) => p.kind === 'monthly'));
    const cardReleased = sched.reduce((s, x) => s + x.s.filter((r) => r.date <= ref).reduce((a, r) => a + r.net, 0), 0);
    const cardFuture = sched.reduce((s, x) => s + x.s.filter((r) => r.date > ref).reduce((a, r) => a + r.net, 0), 0);
    const nextRepasse = sched.flatMap((x) => x.s).filter((r) => r.date > ref && r.net > 0).sort((a, b) => a.date.localeCompare(b.date))[0] ?? null;
    const openCharges = sum(real.filter((p) => p.status === 'awaiting'));
    const authorized = livePlans.reduce((s, p) => s + Number(p.total_cents), 0);
    const installments = livePlans.reduce((s, p) => s + Number(p.installments), 0);
    const cashFees = cash.reduce((s, p) => s + feeFor(ps, p.method, Number(p.amount_cents)), 0);
    const cardFees = sched.reduce((s, x) => s + x.s.reduce((a, r) => a + r.fee, 0), 0);
    const refunds = sum(real.filter((p) => p.status === 'refunded')) + livePlans.reduce((s, p) => s + Number(p.refunded_cents), 0);
    const refundPending = livePlans.reduce((s, p) => s + Math.max(0, Number(p.refund_requested_cents) - Number(p.refunded_cents)), 0);
    const cancelled = real.filter((p) => p.status === 'cancelled').length;
    // Resultado do mês: dinheiro que entra no mês (pagamentos aprovados + repasses do cartão com data no mês).
    const inMonth = cash.filter((p) => (p.approved_at ?? '').slice(0, 7) === month);
    const repMonth = sched.flatMap((x) => x.s).filter((r) => r.date.slice(0, 7) === month);
    const gross = sum(inMonth) + repMonth.reduce((a, r) => a + r.gross, 0);
    const fees = inMonth.reduce((s, p) => s + feeFor(ps, p.method, Number(p.amount_cents)), 0) + repMonth.reduce((a, r) => a + r.fee, 0);
    const c = pc?.cfg; const vs = (vehicles.data as any[]) ?? [];
    const op = c ? vs.reduce((s, v) => s + vehicleMonthlyCost(c, v.category_id, (v.tier ?? 'essencial') as Tier), 0) : 0;
    const pct = c ? pctOf(gross, c.costs.tax_bp + c.costs.commission_bp + c.costs.reserve_bp + (c.costs.default_bp ?? 0)) : 0;
    const costs = op + pct; const net = gross - fees - costs; const now = asOf;
    return { adhesion, monthlyCash, cardReleased, cardFuture, nextRepasse, openCharges, authorized, installments, plans: livePlans.length, cashFees, cardFees, refunds, refundPending, cancelled,
      received: adhesion + monthlyCash + cardReleased, receivable: openCharges + cardFuture,
      gross, fees, costs, net, margin: gross > 0 ? net / gross : null,
      declined: realPlans.filter((p) => ['declined', 'insufficient_limit'].includes(p.status)).length,
      overdue: real.filter((p) => p.status === 'awaiting' && p.kind === 'monthly' && p.due_date && p.due_date.slice(0, 10) < now).length };
  }, [ps, real, month, pc, vehicles.data, sched, livePlans, realPlans, asOf]);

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
      toast('success', `Rotina de ${fmtDate(r.as_of)}: ${r.boletos} boleto(s) e ${r.pix ?? 0} PIX gerado(s), ${r.dunning ?? 0} aviso(s) de inadimplência. Cartão: parcelado, nada a cobrar.`);
      pays.reload(); plans.reload();
    } catch (e: any) { toast('error', e.message); } finally { setRunning(false); }
  };
  const doRefund = async () => {
    try { const r = await api<any>('admin/billing/plan-refund', { auth: true, body: { tenant_id: tenant.id, plan_id: refund.id } }); toast('success', `Estorno de ${fmtBRL(r.refunded_cents)} processado no cartão.`); setRefund(null); plans.reload(); }
    catch (e: any) { toast('error', e.message); }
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
  const planCols: Col<any>[] = [
    { key: 'code', label: 'Proposta', value: (r) => r.quote?.code, render: (r) => <span className="font-mono text-xs">{r.quote?.code}</span> },
    { key: 'name', label: 'Cliente', value: name },
    { key: 'card', label: 'Cartão', value: (r) => `${BRAND_LABEL[r.card_brand] ?? ''} ${r.card_last4 ?? ''}`, render: (r) => <span>{BRAND_LABEL[r.card_brand] ?? 'Cartão'} •••• {r.card_last4}</span> },
    { key: 'parc', label: 'Parcelas', value: (r) => Number(r.installments), render: (r) => <span>{r.installments}x {fmtBRL(r.installment_cents)}<span className="block text-xs text-ink-400">{r.term_months} meses (1ª grátis)</span></span> },
    { key: 'total_cents', label: 'Autorizado', value: (r) => Number(r.total_cents), render: (r) => fmtBRL(r.total_cents) },
    { key: 'fee_cents', label: 'Taxa', value: (r) => Number(r.fee_cents), render: (r) => fmtBRL(r.fee_cents) },
    { key: 'rep', label: 'Repassado / a repassar', value: () => 0, render: (r) => { const x = ['authorized', 'partially_refunded', 'refunded'].includes(r.status) ? repasseSchedule(r) : []; const done = x.filter((y) => y.date <= asOf).reduce((a, y) => a + y.net, 0); const fut = x.filter((y) => y.date > asOf).reduce((a, y) => a + y.net, 0); return <span>{fmtBRL(done)}<span className="block text-xs text-ink-400">a repassar {fmtBRL(fut)}</span></span>; } },
    { key: 'ref', label: 'Estorno', value: (r) => Number(r.refunded_cents), render: (r) => Number(r.refund_requested_cents) > Number(r.refunded_cents) ? <Badge tone="amber">pendente {fmtBRL(Number(r.refund_requested_cents) - Number(r.refunded_cents))}</Badge> : Number(r.refunded_cents) ? fmtBRL(r.refunded_cents) : '—' },
    { key: 'status', label: 'Situação', value: (r) => PLAN_STATUS[r.status]?.[0] ?? r.status, render: (r) => <span className="flex items-center gap-1.5"><Badge tone={PLAN_STATUS[r.status]?.[1] ?? 'gray'}>{PLAN_STATUS[r.status]?.[0] ?? r.status}</Badge>{r.simulated && <Badge tone="blue">simulação</Badge>}{r.reason && !['authorized', 'partially_refunded'].includes(r.status) && <span className="block text-xs text-ink-400">{r.reason}</span>}</span> },
  ];
  const now = asOf; // mesma data da "Posição em" (em simulação, a data da rotina)
  const rows = tab === 'recusados' ? realPlans.filter((p) => ['declined', 'insufficient_limit', 'error'].includes(p.status))
    : tab === 'vencidos' ? real.filter((p) => p.status === 'awaiting' && p.kind === 'monthly' && p.due_date && p.due_date.slice(0, 10) < now)
    : real.filter((p) => p.status === 'awaiting' && (p.boleto_line || p.pix_payload));

  return (
    <div>
      <PageHeader title="Formas de pagamento" subtitle="Adesão (PIX, boleto ou cartão à vista) e mensalidades (cartão parcelado, boleto ou PIX). Integração com o Banco Efí preparada, ainda não conectada." />
      {isDemo && <Notice tone="info" className="mb-4" title="Empresa de demonstração">Cobranças, recusas e confirmações desta empresa são simuladas e não movimentam dinheiro.</Notice>}

      {ind && <>
        <div className="mb-3 flex flex-wrap items-end justify-between gap-3">
          <h2 className="text-lg font-semibold">Posição em {fmtDate(asOf)}</h2>
          <p className="text-xs text-ink-400">Recebido e a receber nunca se misturam. O valor autorizado no cartão não é dinheiro em caixa: entra conforme o repasse do provedor.</p>
        </div>
        <div className="mb-3 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <Stat label="Recebido" value={fmtBRL(ind.received)} hint="adesões + mensalidades pagas + repasses do cartão já liberados" tone="green" />
          <Stat label="A receber" value={fmtBRL(ind.receivable)} hint="boletos/PIX em aberto + repasses futuros do cartão" tone="gold" />
          <Stat label="Adesões recebidas" value={fmtBRL(ind.adhesion)} hint="cobrança independente das mensalidades" />
          <Stat label="Mensalidades recebidas" value={fmtBRL(ind.monthlyCash + ind.cardReleased)} hint={`boleto/PIX ${fmtBRL(ind.monthlyCash)} · repasse cartão ${fmtBRL(ind.cardReleased)}`} />
        </div>
        <div className="mb-3 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <Stat label="Autorizado no cartão" value={fmtBRL(ind.authorized)} hint={`${ind.plans} contrato(s) · ${ind.installments} parcela(s) · não é caixa`} />
          <Stat label="Repasse previsto do cartão" value={fmtBRL(ind.cardFuture)} hint={ind.nextRepasse ? `próximo: ${fmtBRL(ind.nextRepasse.net)} em ${fmtDate(ind.nextRepasse.date)} (estimado, depende do provedor)` : 'nenhum futuro'} />
          <Stat label="Taxas financeiras" value={fmtBRL(ind.cashFees + ind.cardFees)} hint={`boleto/PIX/cartão à vista ${fmtBRL(ind.cashFees)} · parcelado ${fmtBRL(ind.cardFees)}`} />
          <Stat label="Estornos e cancelamentos" value={fmtBRL(ind.refunds)} hint={`${ind.refundPending ? `${fmtBRL(ind.refundPending)} a estornar · ` : ''}${ind.cancelled} parcela(s) cancelada(s)`} tone={ind.refundPending ? 'amber' : undefined} />
        </div>
        <div className="mb-3 mt-6 flex flex-wrap items-end justify-between gap-3">
          <h2 className="text-lg font-semibold">Resultado do mês</h2>
          <Field label="Mês"><Input type="month" value={month} onChange={(e) => setMonth(e.target.value)} className="w-44" /></Field>
        </div>
        <div className="mb-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
          <Stat label="Entradas do mês" value={fmtBRL(ind.gross)} hint="pagamentos aprovados + repasses do cartão no mês" tone="gold" />
          <Stat label="Taxas" value={fmtBRL(ind.fees)} hint="pelas taxas cadastradas abaixo" />
          <Stat label="Custos" value={fmtBRL(ind.costs)} hint="operação dos veículos ativos + impostos/comissões" />
          <Stat label="Receita líquida" value={fmtBRL(ind.net)} tone={ind.net >= 0 ? 'green' : 'amber'} />
          <Stat label="Margem" value={ind.margin == null ? '—' : `${(ind.margin * 100).toFixed(1).replace('.', ',')}%`} tone={ind.margin != null && ind.margin >= 0 ? 'green' : 'amber'} />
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
        <Field label="Vencimento no PIX" hint="O dia só é escolhido pelo cliente no boleto."><Select value={ps.auto_due_day ?? ''} onChange={(e) => upd({ auto_due_day: e.target.value ? Number(e.target.value) : null })} className="w-56">
          <option value="">Dia da ativação de cada veículo</option>{DUE.filter((d) => d <= 28).map((d) => <option key={d} value={d}>Todo dia {String(d).padStart(2, '0')}</option>)}</Select></Field>
        <Field label="Suspensão possível após (dias)" hint="Minuta, cláusula 6.2"><Input type="number" min={2} max={90} value={ps.dunning.suspend_days} onChange={(e) => upd({ dunning: { ...ps.dunning, suspend_days: Number(e.target.value) } })} className="w-28" /></Field>
        <Field label="Rescisão possível após (dias)" hint="Cláusula 6.3"><Input type="number" min={3} max={365} value={ps.dunning.rescind_days} onChange={(e) => upd({ dunning: { ...ps.dunning, rescind_days: Number(e.target.value) } })} className="w-28" /></Field>
      </div>
      <h2 className="mb-3 text-lg font-semibold">Mensalidades no cartão parcelado</h2>
      <div className="mb-4 grid gap-4 rounded-2xl border border-white/10 bg-ink-900 p-5 lg:grid-cols-4">
        <Field label="Máximo de parcelas aceito" hint="Vazio = o máximo do provedor"><Input type="number" min={1} max={36} value={ps.card_plan.max_installments ?? ''} onChange={(e) => upd({ card_plan: { ...ps.card_plan, max_installments: e.target.value ? Number(e.target.value) : null } })} className="w-28" /></Field>
        <Field label="Parcela mínima (R$)"><Input inputMode="decimal" value={centsTxt(ps.card_plan.min_installment_cents)} onChange={(e) => upd({ card_plan: { ...ps.card_plan, min_installment_cents: money(e.target.value) } })} className="w-28" /></Field>
        <Field label="Taxa do parcelado (%)" hint="Sobre o total autorizado"><Input inputMode="decimal" value={(ps.card_plan.fee_bp / 100).toString().replace('.', ',')} onChange={(e) => upd({ card_plan: { ...ps.card_plan, fee_bp: Math.round(Number(e.target.value.replace(',', '.')) * 100) || 0 } })} className="w-28" /></Field>
        <Field label="Taxa fixa por operação (R$)"><Input inputMode="decimal" value={centsTxt(ps.card_plan.fee_fixed_cents)} onChange={(e) => upd({ card_plan: { ...ps.card_plan, fee_fixed_cents: money(e.target.value) } })} className="w-28" /></Field>
      </div>
      <Notice tone="warn" className="mb-4" title="Regras do provedor pendentes de confirmação (Banco Efí)">
        <ul className="mt-1 list-disc space-y-0.5 pl-5 text-sm">
          <li>Quantidade máxima de parcelas (contratos de 12 e 24 meses precisam de 11x e 23x): <b>não confirmado</b>.</li>
          <li>Carência da 1ª parcela (para a 1ª parcela cair depois do mês grátis de cada veículo): <b>não confirmado</b>. Sem carência, a 1ª parcela pode entrar na fatura antes do fim do mês grátis, quando a instalação demora.</li>
          <li>Prazo de repasse e taxas do parcelado lojista: <b>não confirmados</b> (taxas em 0 até o contrato).</li>
          <li>Autorização prolongada/pré-autorização: <b>não utilizada</b> — a operação é uma compra parcelada.</li>
        </ul>
        <p className="mt-2 text-xs">Simulação ({PROVIDER_CAPS.demo.note}): até {PROVIDER_CAPS.demo.max_installments}x, 1ª parcela {PROVIDER_CAPS.demo.first_installment_days} dias após a autorização, sem carência.</p>
      </Notice>
      {owner && <div className="mb-10 flex justify-end"><Button loading={saving} onClick={save}>Salvar formas de pagamento</Button></div>}

      <h2 className="mb-3 text-lg font-semibold">Acompanhamento</h2>
      {isDemo && (
        <div className="mb-4 flex flex-wrap items-end gap-3 rounded-2xl border border-sky-500/30 bg-sky-500/[0.06] p-4">
          <p className="w-full text-sm text-sky-200">Simulação: execute a rotina diária de cobrança como se fosse a data escolhida.</p>
          <Field label="Data da rotina"><Input type="date" value={asOf} onChange={(e) => setAsOf(e.target.value)} className="w-44" /></Field>
          <Button loading={running} onClick={run} icon={<PlayCircle className="size-4" />}>Executar cobrança do dia</Button>
        </div>
      )}
      <Segmented className="mb-4" value={tab} onChange={setTab} options={[{ value: 'parcelado', label: `Cartão parcelado (${livePlans.length})` }, { value: 'recusados', label: 'Recusas no cartão' }, { value: 'vencidos', label: 'Vencidos' }, { value: 'boletos', label: 'Boletos e PIX em aberto' }]} />
      {tab === 'parcelado' || tab === 'recusados'
        ? <DataTable rows={tab === 'parcelado' ? livePlans : rows} loading={plans.loading} cols={planCols} exportName={tab} onRow={tab === 'parcelado' && isDemo ? (r: any) => Number(r.refund_requested_cents) > Number(r.refunded_cents) ? setRefund(r) : undefined : undefined} searchKeys={['quote.code', 'quote.contact_name', 'quote.company_name', 'card_last4']} empty="Nada por aqui." />
        : <DataTable rows={rows} loading={pays.loading} cols={payCols} exportName={tab} onRow={tab === 'boletos' && isDemo ? setBoleto : undefined} searchKeys={['quote.code', 'quote.contact_name', 'quote.company_name']} empty="Nada por aqui." />}
      {refund && (
        <Modal open onClose={() => setRefund(null)} title={`Estorno no cartão — ${refund.quote?.code}`} footer={<Button variant="danger" onClick={doRefund}>Processar estorno (simulação)</Button>}>
          <p className="text-sm text-ink-300">Pedido no cancelamento de serviço: <b>{fmtBRL(Number(refund.refund_requested_cents) - Number(refund.refunded_cents))}</b> de {fmtBRL(refund.total_cents)} autorizados ({refund.installments}x {fmtBRL(refund.installment_cents)}).</p>
          <p className="mt-2 text-xs text-ink-400">O estorno abate as últimas parcelas. Na integração real, a confirmação vem do provedor.</p>
        </Modal>
      )}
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
