// Formas de pagamento: regras de preço por modalidade, taxas e tokenização de demonstração.
// Sem dependências do restante do sistema (usado no navegador, nas funções e nos testes).

export type PayMethod = 'cartao' | 'boleto' | 'pix';
export const PAY_METHODS: PayMethod[] = ['cartao', 'boleto', 'pix'];
/** Forma das mensalidades. Cartão = compra parcelada com o limite total comprometido (não é recorrência). */
export const PAY_LABEL: Record<PayMethod, string> = { cartao: 'Cartão de crédito parcelado', boleto: 'Boleto bancário', pix: 'PIX' };
/** Forma da adesão (cobrança independente das mensalidades). */
export const ADHESION_LABEL: Record<PayMethod, string> = { cartao: 'Cartão de crédito à vista', boleto: 'Boleto bancário', pix: 'PIX' };
export const PAY_SHORT: Record<PayMethod, string> = { cartao: 'Cartão', boleto: 'Boleto', pix: 'PIX' };
export const isPayMethod = (v: unknown): v is PayMethod => typeof v === 'string' && (PAY_METHODS as string[]).includes(v);

export interface MethodCfg { enabled: boolean; fee_bp: number; fee_fixed_cents: number }
/** Diferença de preço mensal por modalidade. category_id/tier nulos = todas. value: centavos (fixed) ou pontos-base (percent). */
export interface MethodPriceRule { method: PayMethod; category_id: string | null; tier: 'essencial' | 'premium' | null; kind: 'fixed' | 'percent'; value: number }
export interface PaymentSettings {
  preferred: PayMethod;
  methods: Record<PayMethod, MethodCfg>;
  rules: MethodPriceRule[];
  /** Regras de preço por modalidade ainda não aprovadas pelo proprietário (parâmetro de demonstração). */
  rules_approved: boolean;
  retry: { max_attempts: number; interval_days: number };
  /** Emissão do boleto: dias antes do vencimento. */
  boleto_days_before: number;
  /** Cartão e PIX: vencimento definido automaticamente. null = dia da ativação de cada veículo; número = dia fixo. */
  auto_due_day: number | null;
  /** Inadimplência (minuta V3, cláusula 6): aviso, suspensão (6.2: 15 dias) e rescisão possível (6.3: 60 dias). */
  dunning: { notice_days: number; suspend_days: number; rescind_days: number };
  /** Provedor: 'none' (sem integração), 'efi' (preparado, não conectado). */
  gateway: 'none' | 'efi';
  /** Mensalidades no cartão parcelado: limites definidos pelo proprietário (somados às regras do provedor). */
  card_plan: CardPlanCfg;
}
export interface CardPlanCfg {
  /** Máximo de parcelas aceito pela empresa; null = o máximo do provedor. */
  max_installments: number | null;
  /** Parcela mínima aceita (centavos). */
  min_installment_cents: number;
  /** Taxa do parcelado (lojista) sobre o total autorizado, em pontos-base, e taxa fixa por operação. 0 até o contrato com o banco. */
  fee_bp: number; fee_fixed_cents: number;
}

export const DEFAULT_PAYMENT_SETTINGS: PaymentSettings = {
  preferred: 'cartao',
  methods: { cartao: { enabled: true, fee_bp: 0, fee_fixed_cents: 0 }, boleto: { enabled: true, fee_bp: 0, fee_fixed_cents: 0 }, pix: { enabled: true, fee_bp: 0, fee_fixed_cents: 0 } },
  rules: [{ method: 'boleto', category_id: null, tier: null, kind: 'fixed', value: 500 }],
  rules_approved: false,
  retry: { max_attempts: 3, interval_days: 3 },
  boleto_days_before: 5,
  auto_due_day: null,
  dunning: { notice_days: 1, suspend_days: 15, rescind_days: 60 },
  gateway: 'none',
  card_plan: { max_installments: null, min_installment_cents: 500, fee_bp: 0, fee_fixed_cents: 0 },
};

/** Somente o boleto pede ao cliente a escolha do dia de vencimento. */
export const needsDueDay = (m: string | null | undefined) => m === 'boleto';

const int = (v: unknown, d: number, min = 0, max = 1e9) => { const n = Math.trunc(Number(v)); return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : d; };

/** Normaliza o JSON gravado em tenant_settings.payment_settings (valores ausentes ou inválidos usam o padrão). */
export function normalizePaymentSettings(raw: any): PaymentSettings {
  const d = DEFAULT_PAYMENT_SETTINGS; const r = raw && typeof raw === 'object' ? raw : {};
  const methods = Object.fromEntries(PAY_METHODS.map((m) => {
    const x = r.methods?.[m] ?? {}; const dm = d.methods[m];
    return [m, { enabled: typeof x.enabled === 'boolean' ? x.enabled : dm.enabled, fee_bp: int(x.fee_bp, dm.fee_bp, 0, 5000), fee_fixed_cents: int(x.fee_fixed_cents, dm.fee_fixed_cents, 0, 100000) }];
  })) as Record<PayMethod, MethodCfg>;
  if (!PAY_METHODS.some((m) => methods[m].enabled)) methods.pix.enabled = true; // sempre ao menos uma modalidade
  const rules = (Array.isArray(r.rules) ? r.rules : d.rules).filter((x: any) => isPayMethod(x?.method) && (x.kind === 'fixed' || x.kind === 'percent'))
    .slice(0, 100).map((x: any) => ({ method: x.method, category_id: typeof x.category_id === 'string' && x.category_id ? x.category_id : null,
      tier: x.tier === 'essencial' || x.tier === 'premium' ? x.tier : null, kind: x.kind, value: int(x.value, 0, -100000, 100000) }));
  const preferred = isPayMethod(r.preferred) && methods[r.preferred as PayMethod].enabled ? (r.preferred as PayMethod) : PAY_METHODS.find((m) => methods[m].enabled)!;
  return {
    preferred, methods, rules, rules_approved: r.rules_approved === true,
    retry: { max_attempts: int(r.retry?.max_attempts, d.retry.max_attempts, 1, 10), interval_days: int(r.retry?.interval_days, d.retry.interval_days, 1, 30) },
    boleto_days_before: int(r.boleto_days_before, d.boleto_days_before, 1, 30),
    auto_due_day: r.auto_due_day == null || r.auto_due_day === '' ? null : int(r.auto_due_day, 10, 1, 28),
    dunning: { notice_days: int(r.dunning?.notice_days, d.dunning.notice_days, 1, 30), suspend_days: int(r.dunning?.suspend_days, d.dunning.suspend_days, 2, 90),
      rescind_days: int(r.dunning?.rescind_days, d.dunning.rescind_days, 3, 365) },
    gateway: r.gateway === 'efi' ? 'efi' : 'none',
    card_plan: { max_installments: r.card_plan?.max_installments == null || r.card_plan?.max_installments === '' ? null : int(r.card_plan.max_installments, 12, 1, 36),
      min_installment_cents: int(r.card_plan?.min_installment_cents, d.card_plan.min_installment_cents, 0, 1000000),
      fee_bp: int(r.card_plan?.fee_bp, 0, 0, 5000), fee_fixed_cents: int(r.card_plan?.fee_fixed_cents, 0, 0, 100000) },
  };
}

/** Modalidades habilitadas, com a preferencial primeiro. */
export function enabledMethods(ps: PaymentSettings): PayMethod[] {
  return [ps.preferred, ...PAY_METHODS.filter((m) => m !== ps.preferred)].filter((m) => ps.methods[m].enabled);
}

/** Regra mais específica (categoria + plano > categoria > plano > geral) para a modalidade. */
export function methodRule(rules: MethodPriceRule[] | undefined, method: string | null | undefined, category_id: string, tier: string) {
  if (!rules?.length || !method) return null;
  const score = (r: MethodPriceRule) => (r.category_id ? 2 : 0) + (r.tier ? 1 : 0);
  return rules.filter((r) => r.method === method && (r.category_id == null || r.category_id === category_id) && (r.tier == null || r.tier === tier))
    .sort((a, b) => score(b) - score(a))[0] ?? null;
}
/** Diferença mensal unitária da modalidade sobre a mensalidade-base (pode ser negativa, nunca zera a mensalidade). */
export function methodSurcharge(rules: MethodPriceRule[] | undefined, method: string | null | undefined, category_id: string, tier: string, baseMonthly: number) {
  const r = methodRule(rules, method, category_id, tier);
  if (!r || !r.value) return 0;
  const v = r.kind === 'fixed' ? r.value : Math.round((baseMonthly * r.value) / 10000);
  return Math.max(v, -(baseMonthly - 1));
}

/** Taxa estimada do provedor para um valor recebido na modalidade. */
export const feeFor = (ps: PaymentSettings, method: string, amount: number) => {
  const m = isPayMethod(method) ? ps.methods[method] : null;
  return m && amount > 0 ? Math.round((amount * m.fee_bp) / 10000) + m.fee_fixed_cents : 0;
};

// ===================== Cartão parcelado: capacidades do provedor e cálculo =====================
/**
 * O que o provedor aceita no parcelado. NADA disso foi confirmado com o Banco Efí: lá tudo fica null (pendente).
 * O provedor de demonstração declara valores assumidos apenas para a simulação.
 */
export interface ProviderCaps {
  provider: 'demo' | 'efi';
  /** Máximo de parcelas na compra parcelada. */
  max_installments: number | null;
  /** Dias, a partir da autorização, até a 1ª parcela entrar na fatura do cliente (e até o 1º repasse). */
  first_installment_days: number | null;
  /** Permite adiar a 1ª parcela (carência) para depois da instalação. */
  deferred_first_installment: boolean | null;
  /** Permite manter uma autorização (pré-autorização) por meses. Não é usada: a operação é uma compra parcelada. */
  long_authorization: boolean | null;
  confirmed: boolean;
  note: string;
}
export const PROVIDER_CAPS: Record<'demo' | 'efi', ProviderCaps> = {
  demo: { provider: 'demo', max_installments: 24, first_installment_days: 30, deferred_first_installment: false, long_authorization: false, confirmed: false,
    note: 'Simulação: valores assumidos somente para teste, sem relação com nenhum banco.' },
  efi: { provider: 'efi', max_installments: null, first_installment_days: null, deferred_first_installment: null, long_authorization: null, confirmed: false,
    note: 'Pendente de confirmação com o Banco Efí: quantidade máxima de parcelas (11 e 23), carência da 1ª parcela, prazo de repasse e taxas.' },
};

export interface CardPlanQuote {
  ok: boolean; reason: string | null;
  /** Parcelas = prazo − 1 (a 1ª mensalidade é grátis e não entra no parcelamento). */
  installments: number; installment_cents: number; total_cents: number; fee_cents: number; net_cents: number;
  /** Limite que o cartão precisa ter disponível. */
  limit_cents: number; first_installment_days: number | null;
}
/** Valor integral das mensalidades pagas (sem a adesão e sem a 1ª mensalidade grátis), dividido em parcelas iguais. */
export function cardPlanQuote(monthlyTotal: number, term: number, caps: ProviderCaps | null, cfg: CardPlanCfg): CardPlanQuote {
  const installments = Math.max(1, Math.trunc(term) - 1);
  const total = Math.max(0, Math.round(monthlyTotal)) * installments;
  const fee = total > 0 ? Math.round((total * cfg.fee_bp) / 10000) + cfg.fee_fixed_cents : 0;
  const base = { installments, installment_cents: Math.max(0, Math.round(monthlyTotal)), total_cents: total, fee_cents: fee, net_cents: total - fee, limit_cents: total,
    first_installment_days: caps?.first_installment_days ?? null };
  const max = caps?.max_installments == null ? null : cfg.max_installments == null ? caps.max_installments : Math.min(caps.max_installments, cfg.max_installments);
  if (!caps || caps.max_installments == null) return { ...base, ok: false, reason: 'Parcelamento ainda não confirmado com o banco' };
  if (max != null && installments > max) return { ...base, ok: false, reason: `Parcelamento em ${installments}x indisponível (máximo ${max}x)` };
  if (base.installment_cents < cfg.min_installment_cents) return { ...base, ok: false, reason: 'Parcela abaixo do mínimo aceito' };
  return { ...base, ok: true, reason: null };
}
/** Previsão de repasse do parcelado: uma parcela líquida por mês a partir da 1ª (depende do provedor; não é dinheiro em caixa). */
export function repasseSchedule(plan: { authorized_at: string; installments: number; installment_cents: number; fee_cents: number; first_installment_days: number | null; refunded_cents?: number }) {
  const first = plan.first_installment_days ?? 30; const n = Math.max(1, plan.installments);
  const start = Date.parse(String(plan.authorized_at).slice(0, 10) + 'T12:00:00Z');
  const total = n * plan.installment_cents; let refundLeft = Math.max(0, plan.refunded_cents ?? 0);
  const out: { n: number; date: string; gross: number; fee: number; net: number }[] = [];
  for (let k = n; k >= 1; k--) { // estornos abatem as últimas parcelas; a taxa acompanha o valor de cada parcela
    let gross = plan.installment_cents; const cut = Math.min(gross, refundLeft); gross -= cut; refundLeft -= cut;
    const fee = total > 0 ? Math.round((gross * plan.fee_cents) / total) : 0;
    out.unshift({ n: k, date: new Date(start + (first + 30 * (k - 1)) * 86400000).toISOString().slice(0, 10), gross, fee, net: gross - fee });
  }
  return out;
}

// ===================== Cartão: validação e tokenização =====================
export const cardDigits = (v: string) => v.replace(/\D/g, '');
export function luhnOk(num: string) {
  const d = cardDigits(num); if (d.length < 13 || d.length > 19) return false;
  let s = 0; for (let i = 0; i < d.length; i++) { let x = Number(d[d.length - 1 - i]); if (i % 2) { x *= 2; if (x > 9) x -= 9; } s += x; }
  return s % 10 === 0;
}
export function cardBrand(num: string): string {
  const d = cardDigits(num);
  if (/^4/.test(d)) return 'visa';
  if (/^(5[1-5]|2[2-7])/.test(d)) return 'mastercard';
  if (/^3[47]/.test(d)) return 'amex';
  if (/^(636368|438935|504175|451416|636297|5067|4576|4011|506699)/.test(d)) return 'elo';
  if (/^(606282|3841)/.test(d)) return 'hipercard';
  return 'outra';
}
export const BRAND_LABEL: Record<string, string> = { visa: 'Visa', mastercard: 'Mastercard', amex: 'American Express', elo: 'Elo', hipercard: 'Hipercard', outra: 'Cartão' };
export function expiryOk(mm: number, yy: number, now = new Date()) {
  if (!(mm >= 1 && mm <= 12)) return false;
  const y = yy < 100 ? 2000 + yy : yy;
  return y > now.getFullYear() || (y === now.getFullYear() && mm >= now.getMonth() + 1);
}
/** Cartões de teste da demonstração: final 0002 = recusado pelo emissor; final 9995 = limite insuficiente para o parcelado. */
export const DEMO_DECLINE_SUFFIX = '0002';
export const DEMO_NOLIMIT_SUFFIX = '9995';
export interface CardToken { token: string; brand: string; last4: string; exp_month: number; exp_year: number; holder: string }
/**
 * Tokenização de demonstração, feita no navegador: o número completo e o CVV nunca saem do aparelho.
 * Na integração real, este passo é substituído pela biblioteca de tokenização do provedor (Banco Efí), que devolve
 * um payment_token de uso único; o servidor só recebe o token, a bandeira e os 4 últimos dígitos.
 */
export function demoTokenize(input: { number: string; holder: string; exp_month: number; exp_year: number; cvv: string }): CardToken {
  const d = cardDigits(input.number);
  if (!luhnOk(d)) throw new Error('Número do cartão inválido');
  if (!expiryOk(input.exp_month, input.exp_year)) throw new Error('Validade do cartão inválida');
  if (!/^\d{3,4}$/.test(input.cvv)) throw new Error('Código de segurança inválido');
  if (input.holder.trim().length < 3) throw new Error('Informe o nome impresso no cartão');
  const rnd = Array.from({ length: 24 }, () => 'abcdefghijklmnopqrstuvwxyz0123456789'[Math.floor(Math.random() * 36)]).join('');
  return { token: `demo_${d.endsWith(DEMO_DECLINE_SUFFIX) ? 'decline' : d.endsWith(DEMO_NOLIMIT_SUFFIX) ? 'nolimit' : 'ok'}_${rnd}`, brand: cardBrand(d), last4: d.slice(-4),
    exp_month: input.exp_month, exp_year: input.exp_year < 100 ? 2000 + input.exp_year : input.exp_year, holder: input.holder.trim().toUpperCase().slice(0, 60) };
}

/** Texto das condições de cobrança registrado na proposta e no contrato (mensalidades; a adesão é cobrada à parte). */
export function paymentTermsText(method: PayMethod, dueDay: number | null, term: number, adhesion?: PayMethod | null) {
  const ad = adhesion ? `Adesão paga à parte, antes das mensalidades, por ${ADHESION_LABEL[adhesion]}. ` : '';
  const due = dueDay ? `vencimento todo dia ${String(dueDay).padStart(2, '0')}` : method === 'boleto' ? 'vencimento no dia escolhido' : 'vencimento mensal no dia da ativação de cada veículo';
  const base = `1ª mensalidade grátis por veículo; mensalidades seguintes cobradas individualmente por veículo ativado, ${due}, até completar ${term} meses`;
  if (method === 'cartao') return `${ad}Cartão de crédito parcelado: depois da confirmação da adesão, o valor integral das mensalidades pagas (${term - 1} mensalidades por veículo, sem a adesão e sem a 1ª mensalidade grátis) é autorizado de uma vez em ${term - 1} parcelas iguais no cartão, comprometendo o limite total; o cliente paga somente as parcelas mensais na fatura. Não há outras cobranças recorrentes sobre o valor parcelado. A data da 1ª parcela na fatura segue as regras do emissor do cartão.`;
  if (method === 'boleto') return `${ad}Boleto bancário: ${base}, com boleto mensal emitido antes de cada vencimento e segunda via pelo link da proposta.`;
  return `${ad}PIX: ${base}, com uma cobrança PIX gerada antes de cada vencimento (não é débito automático: o pagamento é feito pelo cliente).`;
}
