import { describe, it, expect } from 'vitest';
import { priceQuote, toPublic } from '../src/shared/pricing';
import { normalizePaymentSettings, methodSurcharge, enabledMethods, feeFor, demoTokenize, luhnOk, cardBrand, paymentTermsText, DEFAULT_PAYMENT_SETTINGS, type MethodPriceRule } from '../src/shared/payments';
import { makeCfg, CAT } from './fixtures';

const one = (category_id: string, year = 2015) => [{ key: 'a', category_id, quantity: 1, year }];
const BOLETO: MethodPriceRule[] = [{ method: 'boleto', category_id: null, tier: null, kind: 'fixed', value: 500 }];

describe('formas de pagamento: configuração', () => {
  it('padrão: cartão preferencial, boleto +R$ 5,00 pendente de aprovação, 3 tentativas a cada 3 dias', () => {
    const ps = normalizePaymentSettings(null);
    expect([ps.preferred, ps.rules_approved, ps.retry, ps.rules]).toEqual(['cartao', false, { max_attempts: 3, interval_days: 3 }, BOLETO]);
    expect(enabledMethods(ps)).toEqual(['cartao', 'boleto', 'pix']);
  });
  it('preferencial desativada cai para a próxima ativa; nunca fica sem modalidade', () => {
    const ps = normalizePaymentSettings({ ...DEFAULT_PAYMENT_SETTINGS, methods: { cartao: { enabled: false }, boleto: { enabled: false }, pix: { enabled: false } } });
    expect([ps.methods.pix.enabled, ps.preferred]).toEqual([true, 'pix']);
    const p2 = normalizePaymentSettings({ preferred: 'cartao', methods: { cartao: { enabled: false } } });
    expect(p2.preferred).toBe('boleto');
  });
  it('regra mais específica vence: categoria + plano > categoria > geral; percentual sobre a mensalidade', () => {
    const rules: MethodPriceRule[] = [...BOLETO, { method: 'boleto', category_id: 'cat', tier: null, kind: 'fixed', value: 700 },
      { method: 'boleto', category_id: 'cat', tier: 'premium', kind: 'percent', value: 1000 }];
    expect(methodSurcharge(rules, 'boleto', 'outra', 'essencial', 4290)).toBe(500);
    expect(methodSurcharge(rules, 'boleto', 'cat', 'essencial', 4290)).toBe(700);
    expect(methodSurcharge(rules, 'boleto', 'cat', 'premium', 6790)).toBe(679);
    expect(methodSurcharge(rules, 'cartao', 'cat', 'premium', 6790)).toBe(0);
    // desconto nunca zera a mensalidade
    expect(methodSurcharge([{ method: 'pix', category_id: null, tier: null, kind: 'fixed', value: -99999 }], 'pix', 'x', 'essencial', 4290)).toBe(-4289);
  });
  it('taxa financeira: percentual + fixa, somente sobre valor recebido', () => {
    const ps = normalizePaymentSettings({ methods: { cartao: { enabled: true, fee_bp: 399, fee_fixed_cents: 50 } } });
    expect(feeFor(ps, 'cartao', 10000)).toBe(449);
    expect(feeFor(ps, 'cartao', 0)).toBe(0);
    expect(feeFor(ps, 'boleto', 10000)).toBe(0);
  });
});

describe('formas de pagamento: preço final', () => {
  it('boleto soma R$ 5,00 por veículo na mensalidade (Essencial e Premium); cartão e PIX mantêm a tabela; adesão não muda', () => {
    const cfg = { ...makeCfg(), paymentRules: BOLETO, preferredMethod: 'cartao' as const };
    const card = priceQuote(cfg, { items: one(CAT.carro), channel: 'conventional', term: 24 });
    const bol = priceQuote(cfg, { items: one(CAT.carro), channel: 'conventional', term: 24, payMethod: 'boleto' });
    const pix = priceQuote(cfg, { items: one(CAT.carro), channel: 'conventional', term: 24, payMethod: 'pix' });
    for (const t of ['essencial', 'premium'] as const) {
      expect(bol.tiers[t].monthly - card.tiers[t].monthly).toBe(500);
      expect(pix.tiers[t].monthly).toBe(card.tiers[t].monthly);
      expect(bol.tiers[t].adhesion).toBe(card.tiers[t].adhesion);
      expect(bol.tiers[t].monthlySavings).toBe(card.tiers[t].monthlySavings); // não vira "economia" falsa
      expect(bol.tiers[t].lines[0].paySurcharge).toBe(500);
    }
  });
  it('acréscimo por ano e boleto somam; composição não vai para o cliente', () => {
    const y = new Date().getFullYear();
    const cfg = { ...makeCfg(), paymentRules: BOLETO, ageSurcharges: [{ max_age: 2, monthly_cents: 1000 }, { max_age: 5, monthly_cents: 500 }] };
    const base = priceQuote(cfg, { items: one(CAT.carro, 2015), channel: 'conventional', term: 24, payMethod: 'cartao' });
    const r = priceQuote(cfg, { items: one(CAT.carro, y), channel: 'conventional', term: 24, payMethod: 'boleto' });
    expect(r.tiers.essencial.monthly - base.tiers.essencial.monthly).toBe(1500);
    const pub = JSON.stringify(toPublic(r));
    expect(pub).not.toMatch(/ageSurcharge|paySurcharge/);
    expect(toPublic(r).tiers.essencial.monthly).toBe(r.tiers.essencial.monthly);
  });
  it('sem regras: cálculo idêntico ao anterior (preços aprovados preservados)', () => {
    const a = priceQuote(makeCfg(), { items: one(CAT.carro), channel: 'conventional', term: 24 });
    const b = priceQuote(makeCfg(), { items: one(CAT.carro), channel: 'conventional', term: 24, payMethod: 'boleto' });
    expect(b).toEqual(a);
  });
});

describe('cartão: tokenização de demonstração', () => {
  it('valida número (Luhn), validade, código e nome; token não contém o número', () => {
    expect(luhnOk('4111 1111 1111 1111')).toBe(true);
    expect(luhnOk('4111 1111 1111 1112')).toBe(false);
    expect(cardBrand('5555555555554444')).toBe('mastercard');
    const t = demoTokenize({ number: '4111111111111111', holder: 'Maria Silva', exp_month: 12, exp_year: 2030, cvv: '123' });
    expect(t.token).toMatch(/^demo_ok_[a-z0-9]{24}$/);
    expect(JSON.stringify(t)).not.toMatch(/4111111111111111|123"/);
    expect([t.last4, t.brand, t.holder]).toEqual(['1111', 'visa', 'MARIA SILVA']);
    expect(demoTokenize({ number: '4000000000000002', holder: 'Recusa Teste', exp_month: 12, exp_year: 2030, cvv: '123' }).token).toMatch(/^demo_decline_/);
    expect(() => demoTokenize({ number: '4111111111111111', holder: 'Maria', exp_month: 1, exp_year: 2020, cvv: '123' })).toThrow(/Validade/);
    expect(() => demoTokenize({ number: '4111111111111111', holder: 'Maria', exp_month: 12, exp_year: 2030, cvv: '1' })).toThrow(/segurança/);
  });
  it('condições de cobrança registradas no contrato: sem cobrança antecipada, 1ª grátis, por veículo', () => {
    const t = paymentTermsText('cartao', 10, 24);
    expect(t).toMatch(/sem cobrança antecipada/); expect(t).toMatch(/1ª mensalidade grátis/); expect(t).toMatch(/dia 10/); expect(t).toMatch(/por veículo/);
    expect(paymentTermsText('boleto', 5, 12)).toMatch(/segunda via/);
  });
});
