// Configuração de referência (tabela 3.0) compartilhada pelos testes.
import type { PricingConfig, PriceRule, Tier, VolumeTier } from '../../src/shared/pricing';
const C = { moto: 'moto', carro: 'carro', suv: 'caminhonete-suv', cam: 'caminhao', trator: 'trator' };
// [categoria, plano, adesão, convencional 12m, XGS 12m, XGS 24m]
const TABLE: [string, Tier, number, number, number, number][] = [
  [C.moto, 'essencial', 12990, 4490, 4190, 3490], [C.moto, 'premium', 14990, 6990, 6690, 5990],
  [C.carro, 'essencial', 13990, 4990, 4690, 3990], [C.carro, 'premium', 15990, 7490, 7190, 6490],
  [C.suv, 'essencial', 14990, 5490, 5190, 4490], [C.suv, 'premium', 16990, 7990, 7690, 6990],
  [C.cam, 'essencial', 19990, 15000, 13990, 12990],
];
const TRUCK: [number, number | null, number, number][] = [ // de, até, mensal, adesão
  [1, 1, 15000, 19990], [2, 2, 12990, 17990], [3, 4, 10990, 16990], [5, 9, 8990, 15990], [10, 19, 8190, 14990], [20, 24, 7790, 14990], [25, null, 7499, 14990],
];
const TRUCK24 = [13990, 12090, 10190, 8390, 7590, 7290, 6990]; // mensalidade 24 meses por faixa
const prices: PriceRule[] = TABLE.flatMap(([c, tier, adh, conv, x12, x24]) => [
  { category_id: c, tier, channel: 'conventional', term_months: 12, adhesion_cents: adh, monthly_cents: conv, active: true },
  { category_id: c, tier, channel: 'conventional', term_months: 24, adhesion_cents: adh, monthly_cents: c === C.cam ? 13990 : conv - 700, active: true },
  { category_id: c, tier, channel: 'xgs', term_months: 12, adhesion_cents: adh, monthly_cents: x12, active: true },
  { category_id: c, tier, channel: 'xgs', term_months: 24, adhesion_cents: adh, monthly_cents: x24, active: true },
]);
const volumeTiers: VolumeTier[] = TRUCK.map(([min, max, m, a], i) => ({ category_id: C.cam, min_qty: min, max_qty: max, monthly_cents: m, monthly_24_cents: TRUCK24[i], adhesion_cents: a, active: true }));
const cat = (id: string, kind: string, premium: boolean, mode: 'auto' | 'custom' = 'auto') => ({ id, slug: id, name: id, kind, pricing_mode: mode, premium_enabled: premium, active: true });
export const cfg = (over: Partial<PricingConfig> = {}): PricingConfig => ({
  categories: [cat(C.moto, 'moto', true), cat(C.carro, 'car', true), cat(C.suv, 'suv', true), cat(C.cam, 'truck', false), cat(C.trator, 'tractor', false, 'custom')],
  prices, volumeTiers,
  costs: { equipment_cents: 20000, installation_cents: 10000, freight_cents: 0, blocker_cents: 0, other_per_vehicle_cents: 0,
    tow_monthly_cents: 2000, premium_op_includes_tow: true, op_monthly_essencial_cents: 1800, op_monthly_premium_cents: 3800,
    tax_bp: 0, commission_bp: 0, reserve_bp: 0, franchise_monthly_cents: 10000, chip_unit_monthly_cents: 890, chip_count: 46, other_fixed_monthly_cents: 10000 },
  categoryCosts: [], discounts: [], discountsEnabled: false, discountStacking: false, maxDiscountBp: 3000, minMarginCents: 3000,
  maxVehiclesAuto: 49, allowedTerms: [12, 24], conventionalTerms: [12, 24], marginHealthyBp: 2000, marginMinBp: 1000, ...over,
});
export default cfg;
