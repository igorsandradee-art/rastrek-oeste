import { methodSurcharge, type MethodPriceRule, type PayMethod } from './payments';
// Motor de precificação — fonte única de verdade (usado no backend e no admin).
// Valores em centavos inteiros; percentuais em pontos-base (100 = 1%).

export type Tier = 'essencial' | 'premium';
export type Channel = 'conventional' | 'xgs' | 'marte' | 'combo';
export const TIERS: Tier[] = ['essencial', 'premium'];

export interface CategoryCfg {
  id: string; slug: string; name: string; kind: string;
  pricing_mode: 'auto' | 'custom'; premium_enabled: boolean; active: boolean;
}
export interface PriceRule {
  category_id: string; tier: Tier; channel: Channel; term_months: number;
  adhesion_cents: number; monthly_cents: number; active: boolean;
}
export interface Costs {
  equipment_cents: number; installation_cents: number; freight_cents: number; blocker_cents: number;
  tow_monthly_cents: number; premium_op_includes_tow: boolean;
  op_monthly_essencial_cents: number; op_monthly_premium_cents: number;
  tax_bp: number; commission_bp: number; reserve_bp: number; other_per_vehicle_cents: number;
  franchise_monthly_cents: number; chip_unit_monthly_cents: number; chip_count: number; other_fixed_monthly_cents: number;
  /** Opcionais (editáveis no painel). */
  maintenance_monthly_cents?: number; default_bp?: number; franchise_included_chips?: number; franchise_extra_chip_cents?: number;
  extra_fixed_monthly_cents?: number; capital_available_cents?: number;
}
/** Tabela progressiva por quantidade da categoria (ex.: caminhões). Valores unitários, condição convencional. */
export interface VolumeTier { category_id: string; min_qty: number; max_qty: number | null; adhesion_cents: number; monthly_cents: number; active: boolean;
  /** Mensalidade unitária para prazos de 24 meses ou mais (opcional; sem ela vale monthly_cents). */
  monthly_24_cents?: number | null }
export interface CategoryCost {
  category_id: string; equipment_cents: number | null; installation_cents: number | null;
  op_monthly_essencial_cents: number | null; op_monthly_premium_cents: number | null;
}
export interface DiscountRule {
  id: string; name: string; kind: 'quantity' | 'category' | 'partner' | 'term' | 'campaign';
  min_qty: number | null; max_qty: number | null; category_id: string | null; channel: Channel | null;
  term_months: number | null; percent_bp: number; applies_to: 'monthly' | 'adhesion' | 'both';
  stackable: boolean; requires_custom: boolean; starts_at: string | null; ends_at: string | null; active: boolean;
}
export interface PricingConfig {
  categories: CategoryCfg[];
  prices: PriceRule[];
  costs: Costs;
  categoryCosts: CategoryCost[];
  discounts: DiscountRule[];
  discountsEnabled: boolean;
  discountStacking: boolean;
  maxDiscountBp: number;
  minMarginCents: number;
  maxVehiclesAuto: number;
  allowedTerms: number[];
  volumeTiers?: VolumeTier[];
  /** Prazos permitidos na modalidade convencional (padrão: todos os allowedTerms). */
  conventionalTerms?: number[];
  /** Margem ≥ saudável: automática; entre mínima e saudável: aprovação administrativa; abaixo da mínima: bloqueada. */
  marginHealthyBp?: number;
  marginMinBp?: number;
  /** Acréscimo mensal por idade do veículo (anos de uso = ano atual − ano do veículo). Vale para Essencial e Premium. */
  ageSurcharges?: AgeSurcharge[];
  /** Diferença de preço mensal por forma de pagamento (ex.: boleto). */
  paymentRules?: MethodPriceRule[];
  /** Forma de pagamento usada quando a proposta não informa (preferencial). */
  preferredMethod?: PayMethod;
}
export interface AgeSurcharge { max_age: number; monthly_cents: number }
export type MarginStatus = 'healthy' | 'approval' | 'blocked';
export interface QuoteItemInput { key: string; category_id: string; quantity: number; year?: number | null }
export interface ManualOverride { key: string; tier: Tier; adhesion_cents?: number; monthly_cents?: number }
export interface QuoteInput {
  items: QuoteItemInput[]; channel: Channel; term: number;
  manualDiscountBp?: number; overrides?: ManualOverride[]; now?: Date;
  /** Forma de pagamento (cartao, boleto, pix). Sem ela, vale a preferencial. */
  payMethod?: string | null;
}

export interface LineInternal {
  unitCostUpfront: number; unitRecurringMonthly: number; unitPctCosts: number;
  unitResult: number; result: number; marginBp: number; paybackMonths: number | null; ok: boolean; status: MarginStatus;
  /** Capital necessário por unidade: custos iniciais + custo recorrente do 1º mês (gratuito). */
  unitCapital: number;
}
export interface Line {
  key: string; category_id: string; category_name: string; quantity: number; appliedTier: Tier;
  premiumFallback: boolean;
  unitAdhesion: number; unitMonthly: number; unitConvAdhesion: number; unitConvMonthly: number;
  /** Acréscimo mensal unitário por ano do veículo (já incluído em unitMonthly). */
  ageSurcharge?: number;
  /** Diferença mensal unitária da forma de pagamento (já incluída em unitMonthly). */
  paySurcharge?: number;
  discountBp: number; discountNames: string[];
  adhesion: number; monthly: number; convAdhesion: number; convMonthly: number;
  internal: LineInternal;
}
export type Unavailable = 'custom_only' | 'premium_unavailable' | 'below_margin' | 'fleet_custom' | 'no_price' | 'invalid_term';
export interface TierResult {
  tier: Tier; available: boolean; reason?: Unavailable;
  lines: Line[];
  adhesion: number; monthly: number; convAdhesion: number; convMonthly: number;
  monthlySavings: number; contractSavings: number;
  contractTotal: number;      // adesão + mensalidade × (prazo − 1)
  convContractTotal: number;
  internal: { result: number; investment: number; capital: number; marginBp: number; ok: boolean; status: MarginStatus; approvalRequired: boolean; paybackMonths: number | null; mrr: number };
}
export interface QuoteResult {
  term: number; channel: Channel; totalVehicles: number; autoVehicles: number;
  customItemKeys: string[]; tiers: Record<Tier, TierResult>;
  alternativeTerms: number[];   // prazos alternativos válidos quando algum plano é bloqueado
}

/** Arredondamento comercial (meio para cima) de centavos. */
export const roundCents = (v: number) => Math.round(v + Number.EPSILON * Math.sign(v));
export const applyBp = (cents: number, bp: number) => roundCents((cents * (10000 - bp)) / 10000);
export const pctOf = (cents: number, bp: number) => roundCents((cents * bp) / 10000);

function findPrice(cfg: PricingConfig, category_id: string, tier: Tier, channel: Channel, term: number) {
  return cfg.prices.find((p) => p.active && p.category_id === category_id && p.tier === tier && p.channel === channel && p.term_months === term);
}

function activeAt(r: DiscountRule, now: Date) {
  if (!r.active) return false;
  if (r.starts_at && new Date(r.starts_at) > now) return false;
  if (r.ends_at && new Date(r.ends_at) < now) return false;
  return true;
}

function pickDiscounts(cfg: PricingConfig, totalQty: number, category_id: string, channel: Channel, term: number, now: Date) {
  if (!cfg.discountsEnabled) return { monthlyBp: 0, adhesionBp: 0, names: [] as string[] };
  const eligible = cfg.discounts.filter((r) => activeAt(r, now) && !r.requires_custom && r.percent_bp > 0 && (
    (r.min_qty == null || totalQty >= r.min_qty) && (r.max_qty == null || totalQty <= r.max_qty) &&
    (r.category_id == null || r.category_id === category_id) && (r.channel == null || r.channel === channel) &&
    (r.term_months == null || r.term_months === term)));
  const combine = (target: 'monthly' | 'adhesion') => {
    const rs = eligible.filter((r) => r.applies_to === target || r.applies_to === 'both');
    if (!rs.length) return { bp: 0, names: [] as string[] };
    if (cfg.discountStacking) {
      const stack = rs.filter((r) => r.stackable);
      const best = rs.filter((r) => !r.stackable).sort((a, b) => b.percent_bp - a.percent_bp)[0];
      const used = best ? [best, ...stack] : stack;
      return { bp: Math.min(cfg.maxDiscountBp, used.reduce((s, r) => s + r.percent_bp, 0)), names: used.map((r) => r.name) };
    }
    const best = [...rs].sort((a, b) => b.percent_bp - a.percent_bp)[0];
    return { bp: Math.min(cfg.maxDiscountBp, best.percent_bp), names: [best.name] };
  };
  const m = combine('monthly'); const a = combine('adhesion');
  return { monthlyBp: m.bp, adhesionBp: a.bp, names: [...new Set([...m.names, ...a.names])] };
}

export function fleetRequiresCustom(cfg: PricingConfig, totalQty: number, now = new Date()) {
  if (totalQty > cfg.maxVehiclesAuto) return true;
  if (!cfg.discountsEnabled) return false;
  return cfg.discounts.some((r) => activeAt(r, now) && r.requires_custom && r.kind === 'quantity' &&
    (r.min_qty == null || totalQty >= r.min_qty) && (r.max_qty == null || totalQty <= r.max_qty));
}

function unitCosts(cfg: PricingConfig, category_id: string, tier: Tier) {
  const c = cfg.costs; const cc = cfg.categoryCosts.find((x) => x.category_id === category_id);
  const equipment = cc?.equipment_cents ?? c.equipment_cents;
  const installation = cc?.installation_cents ?? c.installation_cents;
  const opEss = cc?.op_monthly_essencial_cents ?? c.op_monthly_essencial_cents;
  const opPrem = cc?.op_monthly_premium_cents ?? c.op_monthly_premium_cents;
  // Provisão nunca abaixo do custo real por unidade (chip + rateio de fixos + manutenção).
  const real = realUnitMonthly(c);
  const ess = Math.max(opEss, real);
  const prem = Math.max(opPrem, real + (c.premium_op_includes_tow ? c.tow_monthly_cents : 0));
  const recurring = tier === 'premium' ? prem + (c.premium_op_includes_tow ? 0 : c.tow_monthly_cents) : ess;
  return { upfront: equipment + installation + c.freight_cents + c.blocker_cents + c.other_per_vehicle_cents, recurring };
}

/** Custo recorrente mensal estimado de um veículo ativo (mesma provisão usada na margem). */
export const vehicleMonthlyCost = (cfg: PricingConfig, category_id: string, tier: Tier) => unitCosts(cfg, category_id, tier).recurring;

/** Resultado contratual unitário = adesão + mensal×(m−1) − custos iniciais − recorrentes×m − % sobre receita. */
export function unitContractResult(cfg: PricingConfig, category_id: string, tier: Tier, adhesion: number, monthly: number, term: number) {
  const { upfront, recurring } = unitCosts(cfg, category_id, tier);
  const revenue = adhesion + monthly * (term - 1);
  const pctBp = cfg.costs.tax_bp + cfg.costs.commission_bp + cfg.costs.reserve_bp + (cfg.costs.default_bp ?? 0);
  const pctCosts = pctOf(revenue, pctBp);
  const result = revenue - upfront - recurring * term - pctCosts;
  // Payback: meses até o fluxo acumulado cobrir o investimento (mês 1 grátis)
  let cash = adhesion - pctOf(adhesion, pctBp) - upfront; let payback: number | null = null;
  const netMonthly = monthly - pctOf(monthly, pctBp) - recurring;
  for (let m = 1; m <= term; m++) {
    cash += (m === 1 ? 0 : netMonthly) - (m === 1 ? recurring : 0);
    if (cash >= 0) { payback = m; break; }
  }
  return { upfront, recurring, pctCosts, revenue, result, payback };
}

/** Custo real mensal por unidade: chip + rateio de franquia (progressiva) e fixos pela base de chips + manutenção. */
export function realUnitMonthly(c: Costs) {
  const fixed = franchiseTotal(c) + c.other_fixed_monthly_cents + (c.extra_fixed_monthly_cents ?? 0);
  return roundCents(c.chip_unit_monthly_cents + (c.chip_count > 0 ? fixed / c.chip_count : 0) + (c.maintenance_monthly_cents ?? 0));
}
export function franchiseTotal(c: Costs) {
  const inc = c.franchise_included_chips ?? 0;
  return c.franchise_monthly_cents + (inc > 0 ? Math.max(0, c.chip_count - inc) * (c.franchise_extra_chip_cents ?? 0) : 0);
}
export function marginStatus(cfg: PricingConfig, result: number, revenue: number): { ok: boolean; status: MarginStatus } {
  const bp = revenue > 0 ? (result / revenue) * 10000 : -Infinity;
  const min = cfg.marginMinBp ?? 0, healthy = cfg.marginHealthyBp ?? 0;
  const blocked = result <= 0 || result < cfg.minMarginCents || bp < min;
  const status: MarginStatus = blocked ? 'blocked' : bp < healthy ? 'approval' : 'healthy';
  return { ok: !blocked, status };
}
export function volumeTierFor(cfg: PricingConfig, category_id: string, qty: number) {
  return (cfg.volumeTiers ?? []).find((v) => v.active && v.category_id === category_id && qty >= v.min_qty && (v.max_qty == null || qty <= v.max_qty)) ?? null;
}
type UnitPrice = { adhesion_cents: number; monthly_cents: number };
/**
 * Preço unitário da linha. Com tabela progressiva, ela é a condição convencional; parceiros (XGS) recebem
 * a MELHOR condição elegível (menor mensalidade) entre o preço do parceiro e a faixa — nunca a soma de descontos.
 * Se o total do contrato diminuir ao aumentar a quantidade, a faixa é mantida e a proposta vai para análise manual.
 */
export function resolveUnitPrice(cfg: PricingConfig, category_id: string, tier: Tier, channel: Channel, term: number, qty: number):
  { p: UnitPrice; conv: UnitPrice; manual: boolean } | null {
  const convTerms = cfg.conventionalTerms?.length ? cfg.conventionalTerms : cfg.allowedTerms;
  const rule = findPrice(cfg, category_id, tier, channel, term);
  const convRule = findPrice(cfg, category_id, tier, 'conventional', term) ?? convTerms.map((t) => findPrice(cfg, category_id, tier, 'conventional', t)).find(Boolean);
  const at = (q: number) => {
    const vt = tier === 'essencial' ? volumeTierFor(cfg, category_id, q) : null;
    const conv: UnitPrice | undefined = vt ? { adhesion_cents: vt.adhesion_cents, monthly_cents: term >= 24 && vt.monthly_24_cents ? vt.monthly_24_cents : vt.monthly_cents } : convRule;
    let p: UnitPrice | undefined;
    if (channel === 'conventional') p = vt ? conv : rule;
    else if (vt) p = rule && conv && rule.monthly_cents < conv.monthly_cents ? { adhesion_cents: vt.adhesion_cents, monthly_cents: rule.monthly_cents } : conv;
    else p = rule;
    return { p, conv, vt };
  };
  const cur = at(qty);
  if (!cur.p || !cur.conv) return null;
  let manual = false;
  if (cur.vt && qty > 1) {
    const prev = at(qty - 1);
    const tot = (u: UnitPrice, q: number) => (u.adhesion_cents + u.monthly_cents * (term - 1)) * q;
    if (prev.p && tot(cur.p, qty) < tot(prev.p, qty - 1)) manual = true;
  }
  return { p: cur.p, conv: cur.conv, manual };
}

/** Acréscimo mensal pela idade do veículo: a faixa de menor idade máxima que o atende. Sem ano informado, sem acréscimo. */
export function ageSurchargeFor(cfg: Pick<PricingConfig, 'ageSurcharges'>, year: number | null | undefined, now = new Date()) {
  if (!year || !cfg.ageSurcharges?.length) return 0;
  const age = Math.max(0, now.getFullYear() - year);
  const hit = [...cfg.ageSurcharges].filter((a) => a.monthly_cents > 0).sort((a, b) => a.max_age - b.max_age).find((a) => age <= a.max_age);
  return hit ? Math.round(hit.monthly_cents) : 0;
}

export function priceQuote(cfg: PricingConfig, input: QuoteInput): QuoteResult {
  const now = input.now ?? new Date();
  const term = input.term;
  const payMethod = input.payMethod ?? cfg.preferredMethod ?? null;
  const cats = new Map(cfg.categories.map((c) => [c.id, c]));
  const customItemKeys = input.items.filter((i) => cats.get(i.category_id)?.pricing_mode !== 'auto').map((i) => i.key);
  const autoItems = input.items.filter((i) => cats.get(i.category_id)?.pricing_mode === 'auto');
  const totalVehicles = input.items.reduce((s, i) => s + i.quantity, 0);
  const autoVehicles = autoItems.reduce((s, i) => s + i.quantity, 0);
  const fleetCustom = fleetRequiresCustom(cfg, totalVehicles, now);
  const convTerms = cfg.conventionalTerms?.length ? cfg.conventionalTerms : cfg.allowedTerms;
  const termOk = (t: number) => cfg.allowedTerms.includes(t) && (input.channel !== 'conventional' || convTerms.includes(t));
  const termValid = termOk(term);
  const catQty = new Map<string, number>();
  for (const i of autoItems) catQty.set(i.category_id, (catQty.get(i.category_id) ?? 0) + i.quantity);

  const build = (tier: Tier, termX: number): TierResult => {
    const lines: Line[] = [];
    let reason: Unavailable | undefined;
    if (!termValid && termX === term) reason = 'invalid_term';
    if (!autoItems.length) reason = reason ?? 'custom_only';
    if (fleetCustom) reason = reason ?? 'fleet_custom';
    const anyPremium = autoItems.some((i) => cats.get(i.category_id)?.premium_enabled);
    if (tier === 'premium' && !anyPremium) reason = reason ?? 'premium_unavailable';

    for (const it of autoItems) {
      const cat = cats.get(it.category_id)!;
      const appliedTier: Tier = tier === 'premium' && cat.premium_enabled ? 'premium' : 'essencial';
      const res = resolveUnitPrice(cfg, it.category_id, appliedTier, input.channel, termX, catQty.get(it.category_id) ?? it.quantity);
      if (!res) { reason = reason ?? 'no_price'; continue; }
      if (res.manual) reason = reason ?? 'fleet_custom';
      // Veículo mais novo: acréscimo fixo na mensalidade (antes dos descontos), igual nos dois planos.
      const age = ageSurchargeFor(cfg, it.year, now);
      const p = age ? { ...res.p, monthly_cents: res.p.monthly_cents + age } : res.p;
      const conv = age ? { ...res.conv, monthly_cents: res.conv.monthly_cents + age } : res.conv;
      // Forma de pagamento: diferença fixa ou percentual sobre a mensalidade (fora dos descontos).
      const pay = methodSurcharge(cfg.paymentRules, payMethod, it.category_id, appliedTier, p.monthly_cents);
      const d = pickDiscounts(cfg, autoVehicles, it.category_id, input.channel, termX, now);
      const manualBp = Math.min(cfg.maxDiscountBp, Math.max(0, input.manualDiscountBp ?? 0));
      const mBp = Math.min(cfg.maxDiscountBp, d.monthlyBp + manualBp);
      const aBp = d.adhesionBp;
      const ov = input.overrides?.find((o) => o.key === it.key && o.tier === tier);
      const unitMonthly = (ov?.monthly_cents ?? applyBp(p.monthly_cents, mBp)) + pay;
      const unitAdhesion = ov?.adhesion_cents ?? applyBp(p.adhesion_cents, aBp);
      const r = unitContractResult(cfg, it.category_id, appliedTier, unitAdhesion, unitMonthly, termX);
      const revenue = r.revenue;
      lines.push({
        key: it.key, category_id: it.category_id, category_name: cat.name, quantity: it.quantity, appliedTier,
        premiumFallback: tier === 'premium' && appliedTier !== 'premium',
        unitAdhesion, unitMonthly, unitConvAdhesion: conv.adhesion_cents, unitConvMonthly: conv.monthly_cents + pay, ageSurcharge: age, paySurcharge: pay,
        discountBp: mBp, discountNames: [...d.names, ...(manualBp ? ['Condição especial'] : []), ...(ov ? ['Proposta especial'] : [])],
        adhesion: unitAdhesion * it.quantity, monthly: unitMonthly * it.quantity,
        convAdhesion: conv.adhesion_cents * it.quantity, convMonthly: (conv.monthly_cents + pay) * it.quantity,
        internal: {
          unitCostUpfront: r.upfront, unitRecurringMonthly: r.recurring, unitPctCosts: r.pctCosts,
          unitResult: r.result, result: r.result * it.quantity,
          marginBp: revenue > 0 ? Math.round((r.result / revenue) * 10000) : 0,
          paybackMonths: r.payback, unitCapital: r.upfront + r.recurring,
          ...marginStatus(cfg, r.result, revenue),
        },
      });
    }
    if (lines.some((l) => !l.internal.ok)) reason = reason ?? 'below_margin';
    const sum = (f: (l: Line) => number) => lines.reduce((s, l) => s + f(l), 0);
    const adhesion = sum((l) => l.adhesion), monthly = sum((l) => l.monthly);
    const convAdhesion = sum((l) => l.convAdhesion), convMonthly = sum((l) => l.convMonthly);
    const contractTotal = adhesion + monthly * (termX - 1);
    const convContractTotal = convAdhesion + convMonthly * (termX - 1);
    const result = sum((l) => l.internal.result);
    const revenue = contractTotal;
    const investment = sum((l) => l.internal.unitCostUpfront * l.quantity);
    const capital = sum((l) => l.internal.unitCapital * l.quantity);
    const status: MarginStatus = !lines.length || lines.some((l) => l.internal.status === 'blocked') ? 'blocked'
      : lines.some((l) => l.internal.status === 'approval') ? 'approval' : 'healthy';
    const paybacks = lines.map((l) => l.internal.paybackMonths);
    return {
      tier, available: !reason, reason, lines, adhesion, monthly, convAdhesion, convMonthly,
      monthlySavings: convMonthly - monthly, contractSavings: convContractTotal - contractTotal,
      contractTotal, convContractTotal,
      internal: {
        result, investment, capital, marginBp: revenue > 0 ? Math.round((result / revenue) * 10000) : 0,
        ok: lines.length > 0 && lines.every((l) => l.internal.ok), status, approvalRequired: status === 'approval',
        paybackMonths: paybacks.some((p) => p == null) ? null : Math.max(0, ...(paybacks as number[])),
        mrr: monthly,
      },
    };
  };

  const tiers = { essencial: build('essencial', term), premium: build('premium', term) };
  const alternativeTerms: number[] = [];
  const blocked = TIERS.filter((t) => tiers[t].reason === 'below_margin' || tiers[t].reason === 'invalid_term');
  if (blocked.length) {
    for (const alt of cfg.allowedTerms) if (alt !== term && termOk(alt) && blocked.some((t) => build(t, alt).available)) alternativeTerms.push(alt);
  }
  return { term, channel: input.channel, totalVehicles, autoVehicles, customItemKeys, tiers, alternativeTerms };
}

/** Remove qualquer informação interna antes de enviar ao cliente. */
export function toPublic(q: QuoteResult) {
  const strip = (t: TierResult) => ({
    tier: t.tier, available: t.available, reason: t.reason === 'below_margin' ? 'unavailable' : t.reason,
    adhesion: t.adhesion, monthly: t.monthly, convAdhesion: t.convAdhesion, convMonthly: t.convMonthly,
    monthlySavings: t.monthlySavings, contractSavings: t.contractSavings, contractTotal: t.contractTotal, convContractTotal: t.convContractTotal,
    lines: t.lines.map((l) => ({
      key: l.key, category_name: l.category_name, quantity: l.quantity, appliedTier: l.appliedTier, premiumFallback: l.premiumFallback,
      unitAdhesion: l.unitAdhesion, unitMonthly: l.unitMonthly, unitConvAdhesion: l.unitConvAdhesion, unitConvMonthly: l.unitConvMonthly,
      discountBp: l.discountBp, discountNames: l.discountNames, adhesion: l.adhesion, monthly: l.monthly, convAdhesion: l.convAdhesion, convMonthly: l.convMonthly,
      ok: l.internal.ok,
    })),
  });
  return {
    term: q.term, channel: q.channel, totalVehicles: q.totalVehicles, autoVehicles: q.autoVehicles,
    customItemKeys: q.customItemKeys, alternativeTerms: q.alternativeTerms,
    tiers: { essencial: strip(q.tiers.essencial), premium: strip(q.tiers.premium) },
  };
}
export type PublicQuote = ReturnType<typeof toPublic> & { byTerm?: Record<string, { essencial: PublicTier; premium: PublicTier; alternativeTerms: number[] }>; selection?: Selection;
  tiers: ReturnType<typeof toPublic>['tiers'] & { mixed?: PublicTier } };
export type PublicTier = ReturnType<typeof toPublic>['tiers']['essencial'];

// ===================== Planos individuais por veículo =====================
/** Plano escolhido: Essencial, Premium ou combinação por veículo ("mixed"). */
export type PlanKey = Tier | 'mixed';
/** Seleção por item da proposta: quantas unidades do item ficam no Premium (o restante fica no Essencial). */
export type Selection = Record<string, number>;
type AnyLine = { key: string; quantity: number; appliedTier: Tier; unitAdhesion: number; unitMonthly: number; unitConvAdhesion: number; unitConvMonthly: number;
  adhesion: number; monthly: number; convAdhesion: number; convMonthly: number; ok?: boolean; internal?: LineInternal };
type AnyTier = { tier: string; available: boolean; reason?: string; lines: AnyLine[]; internal?: TierResult['internal'] };

/** Unidades que podem ir para o Premium em cada item (categoria com Premium habilitado). */
export function premiumCapacity(prem: AnyTier): Record<string, number> {
  return Object.fromEntries(prem.lines.map((l) => [l.key, l.appliedTier === 'premium' ? l.quantity : 0]));
}
/** Normaliza a seleção (limites por item; item ausente = Essencial). Sem seleção, usa o plano informado em todos. */
export function normalizeSelection(ess: AnyTier, prem: AnyTier, sel?: Selection | null, fallback: Tier = 'essencial'): Selection {
  const cap = premiumCapacity(prem); const out: Selection = {};
  for (const l of ess.lines) {
    const raw = sel && sel[l.key] != null ? Math.trunc(Number(sel[l.key])) : fallback === 'premium' ? cap[l.key] ?? 0 : 0;
    out[l.key] = Math.max(0, Math.min(cap[l.key] ?? 0, Number.isFinite(raw) ? raw : 0));
  }
  return out;
}
export function selectionPlan(ess: AnyTier, prem: AnyTier, sel: Selection): Tier | 'mixed' {
  const cap = premiumCapacity(prem);
  const p = ess.lines.reduce((s, l) => s + (sel[l.key] ?? 0), 0);
  const capTotal = ess.lines.reduce((s, l) => s + (cap[l.key] ?? 0), 0);
  if (p === 0) return 'essencial';
  return p === capTotal ? 'premium' : 'mixed';
}
const GLOBAL_REASON = (t: AnyTier) => (t.reason && !['below_margin', 'unavailable', 'premium_unavailable'].includes(t.reason) ? t.reason : undefined);
const lineOk = (l: AnyLine) => (l.internal ? l.internal.ok : l.ok !== false);
function scaleLine<L extends AnyLine>(l: L, q: number): L {
  const out: any = { ...l, quantity: q, adhesion: l.unitAdhesion * q, monthly: l.unitMonthly * q, convAdhesion: l.unitConvAdhesion * q, convMonthly: l.unitConvMonthly * q };
  if (l.internal) out.internal = { ...l.internal, result: l.internal.unitResult * q };
  return out;
}
/**
 * Combina os resultados Essencial e Premium conforme a seleção por veículo. Os preços unitários não mudam com a
 * combinação (faixas de volume e descontos dependem da quantidade total), então o resultado é exato e pode ser
 * reproduzido no navegador; o servidor sempre recalcula e valida antes de gravar ou contratar.
 */
export function composeTier<T extends AnyTier>(ess: T, prem: T, sel: Selection, term: number): T & { plan: Tier | 'mixed'; premiumUnits: number } {
  const lines: AnyLine[] = [];
  let premiumUnits = 0;
  for (const e of ess.lines) {
    const p = Math.max(0, Math.min(e.quantity, sel[e.key] ?? 0));
    const pl = prem.lines.find((x) => x.key === e.key && x.appliedTier === 'premium');
    const pu = pl ? p : 0; premiumUnits += pu;
    if (e.quantity - pu > 0) lines.push(scaleLine(e, e.quantity - pu));
    if (pu > 0 && pl) lines.push(scaleLine(pl, pu));
  }
  const sum = (f: (l: AnyLine) => number) => lines.reduce((s, l) => s + f(l), 0);
  const adhesion = sum((l) => l.adhesion), monthly = sum((l) => l.monthly), convAdhesion = sum((l) => l.convAdhesion), convMonthly = sum((l) => l.convMonthly);
  const contractTotal = adhesion + monthly * (term - 1), convContractTotal = convAdhesion + convMonthly * (term - 1);
  const anyBad = lines.some((l) => !lineOk(l));
  const reason = GLOBAL_REASON(ess) ?? (premiumUnits > 0 ? GLOBAL_REASON(prem) : undefined) ?? (!lines.length ? 'custom_only' : anyBad ? (ess.internal ? 'below_margin' : 'unavailable') : undefined);
  const out: any = { ...ess, tier: 'mixed', available: !reason, reason, lines, adhesion, monthly, convAdhesion, convMonthly,
    monthlySavings: convMonthly - monthly, contractSavings: convContractTotal - contractTotal, contractTotal, convContractTotal,
    plan: selectionPlan(ess, prem, sel), premiumUnits };
  if (ess.internal) {
    const result = sum((l) => l.internal!.result);
    const investment = sum((l) => l.internal!.unitCostUpfront * l.quantity);
    const capital = sum((l) => l.internal!.unitCapital * l.quantity);
    const status: MarginStatus = !lines.length || lines.some((l) => l.internal!.status === 'blocked') ? 'blocked' : lines.some((l) => l.internal!.status === 'approval') ? 'approval' : 'healthy';
    const pbs = lines.map((l) => l.internal!.paybackMonths);
    out.internal = { result, investment, capital, marginBp: contractTotal > 0 ? Math.round((result / contractTotal) * 10000) : 0,
      ok: lines.length > 0 && lines.every((l) => l.internal!.ok), status, approvalRequired: status === 'approval',
      paybackMonths: pbs.some((p) => p == null) ? null : Math.max(0, ...(pbs as number[])), mrr: monthly };
  }
  return out;
}

export function channelFor(partner: 'none' | 'xgs' | 'marte' | 'combo'): Channel {
  return partner === 'none' ? 'conventional' : partner;
}

/** Custo recorrente fixo conhecido (franquia + chips) e custo por unidade na base atual. */
export function fixedRecurring(c: Costs) {
  const total = franchiseTotal(c) + c.chip_unit_monthly_cents * c.chip_count + c.other_fixed_monthly_cents + (c.extra_fixed_monthly_cents ?? 0);
  return { total, perUnit: c.chip_count > 0 ? roundCents(total / c.chip_count) : 0 };
}
