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
}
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
}
export interface QuoteItemInput { key: string; category_id: string; quantity: number }
export interface ManualOverride { key: string; tier: Tier; adhesion_cents?: number; monthly_cents?: number }
export interface QuoteInput {
  items: QuoteItemInput[]; channel: Channel; term: number;
  manualDiscountBp?: number; overrides?: ManualOverride[]; now?: Date;
}

export interface LineInternal {
  unitCostUpfront: number; unitRecurringMonthly: number; unitPctCosts: number;
  unitResult: number; result: number; marginBp: number; paybackMonths: number | null; ok: boolean;
}
export interface Line {
  key: string; category_id: string; category_name: string; quantity: number; appliedTier: Tier;
  premiumFallback: boolean;
  unitAdhesion: number; unitMonthly: number; unitConvAdhesion: number; unitConvMonthly: number;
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
  internal: { result: number; investment: number; marginBp: number; ok: boolean; paybackMonths: number | null; mrr: number };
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
  const recurring = tier === 'premium' ? opPrem + (c.premium_op_includes_tow ? 0 : c.tow_monthly_cents) : opEss;
  return { upfront: equipment + installation + c.freight_cents + c.blocker_cents + c.other_per_vehicle_cents, recurring };
}

/** Resultado contratual unitário = adesão + mensal×(m−1) − custos iniciais − recorrentes×m − % sobre receita. */
export function unitContractResult(cfg: PricingConfig, category_id: string, tier: Tier, adhesion: number, monthly: number, term: number) {
  const { upfront, recurring } = unitCosts(cfg, category_id, tier);
  const revenue = adhesion + monthly * (term - 1);
  const pctBp = cfg.costs.tax_bp + cfg.costs.commission_bp + cfg.costs.reserve_bp;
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

export function priceQuote(cfg: PricingConfig, input: QuoteInput): QuoteResult {
  const now = input.now ?? new Date();
  const term = input.term;
  const cats = new Map(cfg.categories.map((c) => [c.id, c]));
  const customItemKeys = input.items.filter((i) => cats.get(i.category_id)?.pricing_mode !== 'auto').map((i) => i.key);
  const autoItems = input.items.filter((i) => cats.get(i.category_id)?.pricing_mode === 'auto');
  const totalVehicles = input.items.reduce((s, i) => s + i.quantity, 0);
  const autoVehicles = autoItems.reduce((s, i) => s + i.quantity, 0);
  const fleetCustom = fleetRequiresCustom(cfg, totalVehicles, now);
  const termValid = cfg.allowedTerms.includes(term);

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
      const p = findPrice(cfg, it.category_id, appliedTier, input.channel, termX);
      const conv = findPrice(cfg, it.category_id, appliedTier, 'conventional', termX);
      if (!p || !conv) { reason = reason ?? 'no_price'; continue; }
      const d = pickDiscounts(cfg, autoVehicles, it.category_id, input.channel, termX, now);
      const manualBp = Math.min(cfg.maxDiscountBp, Math.max(0, input.manualDiscountBp ?? 0));
      const mBp = Math.min(cfg.maxDiscountBp, d.monthlyBp + manualBp);
      const aBp = d.adhesionBp;
      const ov = input.overrides?.find((o) => o.key === it.key && o.tier === tier);
      const unitMonthly = ov?.monthly_cents ?? applyBp(p.monthly_cents, mBp);
      const unitAdhesion = ov?.adhesion_cents ?? applyBp(p.adhesion_cents, aBp);
      const r = unitContractResult(cfg, it.category_id, appliedTier, unitAdhesion, unitMonthly, termX);
      const revenue = r.revenue;
      lines.push({
        key: it.key, category_id: it.category_id, category_name: cat.name, quantity: it.quantity, appliedTier,
        premiumFallback: tier === 'premium' && appliedTier !== 'premium',
        unitAdhesion, unitMonthly, unitConvAdhesion: conv.adhesion_cents, unitConvMonthly: conv.monthly_cents,
        discountBp: mBp, discountNames: [...d.names, ...(manualBp ? ['Condição especial'] : []), ...(ov ? ['Proposta especial'] : [])],
        adhesion: unitAdhesion * it.quantity, monthly: unitMonthly * it.quantity,
        convAdhesion: conv.adhesion_cents * it.quantity, convMonthly: conv.monthly_cents * it.quantity,
        internal: {
          unitCostUpfront: r.upfront, unitRecurringMonthly: r.recurring, unitPctCosts: r.pctCosts,
          unitResult: r.result, result: r.result * it.quantity,
          marginBp: revenue > 0 ? Math.round((r.result / revenue) * 10000) : 0,
          paybackMonths: r.payback, ok: r.result >= cfg.minMarginCents,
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
    const paybacks = lines.map((l) => l.internal.paybackMonths);
    return {
      tier, available: !reason, reason, lines, adhesion, monthly, convAdhesion, convMonthly,
      monthlySavings: convMonthly - monthly, contractSavings: convContractTotal - contractTotal,
      contractTotal, convContractTotal,
      internal: {
        result, investment, marginBp: revenue > 0 ? Math.round((result / revenue) * 10000) : 0,
        ok: lines.length > 0 && lines.every((l) => l.internal.ok),
        paybackMonths: paybacks.some((p) => p == null) ? null : Math.max(0, ...(paybacks as number[])),
        mrr: monthly,
      },
    };
  };

  const tiers = { essencial: build('essencial', term), premium: build('premium', term) };
  const alternativeTerms: number[] = [];
  const blocked = TIERS.filter((t) => tiers[t].reason === 'below_margin' || tiers[t].reason === 'invalid_term');
  if (blocked.length) {
    for (const alt of cfg.allowedTerms) if (alt !== term && blocked.some((t) => build(t, alt).available)) alternativeTerms.push(alt);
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
    })),
  });
  return {
    term: q.term, channel: q.channel, totalVehicles: q.totalVehicles, autoVehicles: q.autoVehicles,
    customItemKeys: q.customItemKeys, alternativeTerms: q.alternativeTerms,
    tiers: { essencial: strip(q.tiers.essencial), premium: strip(q.tiers.premium) },
  };
}
export type PublicQuote = ReturnType<typeof toPublic>;
export type PublicTier = PublicQuote['tiers']['essencial'];

export function channelFor(partner: 'none' | 'xgs' | 'marte' | 'combo'): Channel {
  return partner === 'none' ? 'conventional' : partner;
}

/** Custo recorrente fixo conhecido (franquia + chips) e custo por unidade na base atual. */
export function fixedRecurring(c: Costs) {
  const total = c.franchise_monthly_cents + c.chip_unit_monthly_cents * c.chip_count + c.other_fixed_monthly_cents;
  return { total, perUnit: c.chip_count > 0 ? roundCents(total / c.chip_count) : 0 };
}
