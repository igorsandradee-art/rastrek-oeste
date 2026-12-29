// Formas de pagamento: regras de preço por modalidade, taxas e tokenização de demonstração.
// Sem dependências do restante do sistema (usado no navegador, nas funções e nos testes).

export type PayMethod = 'cartao' | 'boleto' | 'pix';
export const PAY_METHODS: PayMethod[] = ['cartao', 'boleto', 'pix'];
export const PAY_LABEL: Record<PayMethod, string> = { cartao: 'Cartão de crédito recorrente', boleto: 'Boleto bancário', pix: 'PIX' };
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
/** Cartões de teste da demonstração: final 0002 = recusado pelo emissor. */
export const DEMO_DECLINE_SUFFIX = '0002';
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
  return { token: `demo_${d.endsWith(DEMO_DECLINE_SUFFIX) ? 'decline' : 'ok'}_${rnd}`, brand: cardBrand(d), last4: d.slice(-4),
    exp_month: input.exp_month, exp_year: input.exp_year < 100 ? 2000 + input.exp_year : input.exp_year, holder: input.holder.trim().toUpperCase().slice(0, 60) };
}

/** Texto das condições de cobrança registrado na proposta e no contrato. */
export function paymentTermsText(method: PayMethod, dueDay: number | null, term: number) {
  const due = dueDay ? `vencimento todo dia ${String(dueDay).padStart(2, '0')}` : method === 'boleto' ? 'vencimento no dia escolhido' : 'vencimento mensal no dia da ativação de cada veículo';
  const base = `1ª mensalidade grátis por veículo; mensalidades seguintes cobradas individualmente por veículo ativado, ${due}, até completar ${term} meses`;
  if (method === 'cartao') return `Cartão de crédito recorrente: adesão cobrada no cartão após o aceite; ${base}, debitadas mês a mês no cartão autorizado (sem cobrança antecipada das mensalidades). Recusas são tentadas novamente e o cartão pode ser atualizado pelo link da proposta.`;
  if (method === 'boleto') return `Boleto bancário: adesão por boleto após o aceite; ${base}, com boleto mensal emitido antes de cada vencimento e segunda via pelo link da proposta.`;
  return `PIX: cobrança da adesão gerada automaticamente após o aceite (QR Code e PIX Copia e Cola); ${base}, com uma cobrança PIX gerada antes de cada vencimento (não é débito automático: o pagamento é feito pelo cliente).`;
}
