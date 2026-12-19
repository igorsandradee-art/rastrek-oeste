import type { PricingConfig, PriceRule, Tier, Channel } from '../src/shared/pricing';
export const CAT = { moto: 'c-moto', carro: 'c-carro', suv: 'c-suv', cam: 'c-cam', trator: 'c-trator' };
const base: [string, Tier, number, number, number, number][] = [
  [CAT.moto, 'essencial', 11990, 3990, 3690, 2990], [CAT.carro, 'essencial', 12990, 4490, 3990, 3490],
  [CAT.suv, 'essencial', 13990, 4990, 4990, 4990], [CAT.cam, 'essencial', 14990, 5990, 5990, 5990],
  [CAT.moto, 'premium', 13990, 6490, 6190, 5490], [CAT.carro, 'premium', 14990, 6990, 6490, 5990],
];
const prices: PriceRule[] = [];
for (const [c, tier, adh, conv, x12, x24] of base) for (const term of [12, 24]) {
  const m: Record<Channel, number> = { conventional: conv, marte: conv, xgs: term === 12 ? x12 : x24, combo: term === 12 ? x12 : x24 };
  for (const ch of Object.keys(m) as Channel[]) prices.push({ category_id: c, tier, channel: ch, term_months: term, adhesion_cents: adh, monthly_cents: m[ch], active: true });
}
export const makeCfg = (over: Partial<PricingConfig> = {}): PricingConfig => ({
  categories: [
    { id: CAT.moto, slug: 'moto', name: 'Moto', kind: 'moto', pricing_mode: 'auto', premium_enabled: true, active: true },
    { id: CAT.carro, slug: 'carro', name: 'Carro', kind: 'car', pricing_mode: 'auto', premium_enabled: true, active: true },
    { id: CAT.suv, slug: 'suv', name: 'Caminhonete/SUV', kind: 'suv', pricing_mode: 'auto', premium_enabled: false, active: true },
    { id: CAT.cam, slug: 'caminhao', name: 'Caminhão', kind: 'truck', pricing_mode: 'auto', premium_enabled: false, active: true },
    { id: CAT.trator, slug: 'trator', name: 'Trator', kind: 'tractor', pricing_mode: 'custom', premium_enabled: false, active: true },
  ],
  prices,
  costs: { equipment_cents: 20000, installation_cents: 10000, freight_cents: 0, blocker_cents: 0, tow_monthly_cents: 2000, premium_op_includes_tow: true,
    op_monthly_essencial_cents: 1500, op_monthly_premium_cents: 3500, tax_bp: 0, commission_bp: 0, reserve_bp: 0, other_per_vehicle_cents: 0,
    franchise_monthly_cents: 10000, chip_unit_monthly_cents: 890, chip_count: 46, other_fixed_monthly_cents: 0 },
  categoryCosts: [],
  discounts: [
    { id: 'd1', name: '2–4', kind: 'quantity', min_qty: 2, max_qty: 4, category_id: null, channel: null, term_months: null, percent_bp: 500, applies_to: 'monthly', stackable: false, requires_custom: false, starts_at: null, ends_at: null, active: true },
    { id: 'd2', name: '5–9', kind: 'quantity', min_qty: 5, max_qty: 9, category_id: null, channel: null, term_months: null, percent_bp: 800, applies_to: 'monthly', stackable: false, requires_custom: false, starts_at: null, ends_at: null, active: true },
    { id: 'd3', name: '10–19', kind: 'quantity', min_qty: 10, max_qty: 19, category_id: null, channel: null, term_months: null, percent_bp: 1000, applies_to: 'monthly', stackable: false, requires_custom: false, starts_at: null, ends_at: null, active: true },
    { id: 'd5', name: '50+', kind: 'quantity', min_qty: 50, max_qty: null, category_id: null, channel: null, term_months: null, percent_bp: 0, applies_to: 'monthly', stackable: false, requires_custom: true, starts_at: null, ends_at: null, active: true },
  ],
  discountsEnabled: false, discountStacking: false, maxDiscountBp: 3000, minMarginCents: 3000, maxVehiclesAuto: 200, allowedTerms: [12, 24],
  ...over,
});
