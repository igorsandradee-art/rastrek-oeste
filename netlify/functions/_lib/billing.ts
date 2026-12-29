// Cobranças: adesão (PIX, boleto ou cartão à vista), mensalidades por boleto/PIX e mensalidades no cartão PARCELADO (compra única).
// Provedores: "demo" (empresa de demonstração, nada é movimentado) e "efi" (interface preparada, NÃO conectada).
import { createHmac, timingSafeEqual } from 'node:crypto';
import { db, HttpError, must, randomCode, logEvent, notify } from './core';
import { buildPixPayload } from '../../../src/shared/pix';
import { normalizePaymentSettings, BRAND_LABEL, PROVIDER_CAPS, cardPlanQuote, type PaymentSettings, type ProviderCaps } from '../../../src/shared/payments';
import { fmtBRL } from '../../../src/shared/money';

export interface ChargeResult { status: 'approved' | 'declined' | 'error'; ref: string; reason?: string }
export interface BoletoResult { line: string; ref: string }
export interface InstallmentResult { status: 'approved' | 'declined' | 'insufficient_limit' | 'error'; ref: string; reason?: string }
export interface PaymentGateway {
  name: 'demo' | 'efi';
  simulated: boolean;
  /** Cobra um valor no cartão representado pelo token do provedor (nunca o número do cartão). */
  chargeCard(token: string, amountCents: number, description: string): Promise<ChargeResult>;
  /** Emite um boleto (ou a 2ª via) com vencimento e pagador. */
  issueBoleto(amountCents: number, dueDate: string, payer: { name: string; document: string }): Promise<BoletoResult>;
  /** Gera a cobrança PIX (QR Code + Copia e Cola) com identificador próprio (txid) para baixa automática. Não é débito automático. */
  issuePix(amountCents: number, txid: string, description: string): Promise<{ payload: string; ref: string }>;
  /** O que o provedor aceita no parcelado (nada confirmado no Banco Efí). */
  capabilities: ProviderCaps;
  /** Compra parcelada: autoriza o valor total de uma vez (compromete o limite) e divide em parcelas iguais na fatura. Não é pré-autorização. */
  authorizeInstallments(token: string, totalCents: number, installments: number, description: string): Promise<InstallmentResult>;
  /** Estorno (total ou parcial) de uma operação no cartão. */
  refundCard(ref: string, amountCents: number): Promise<{ ok: boolean; ref: string; reason?: string }>;
}

const DEMO_TOKEN = /^demo_(ok|decline|nolimit)_[a-z0-9]{8,64}$/;
/** Provedor de demonstração: respostas simuladas, sem movimentação financeira. Token "demo_decline_*" = recusa do emissor. */
export const demoGateway: PaymentGateway = {
  name: 'demo', simulated: true,
  async chargeCard(token) {
    if (!DEMO_TOKEN.test(token)) return { status: 'error', ref: '', reason: 'Cartão não autorizado: token inválido' };
    if (token.startsWith('demo_decline_')) return { status: 'declined', ref: `SIM-${randomCode(10)}`, reason: 'Transação não autorizada pelo emissor do cartão' };
    return { status: 'approved', ref: `SIM-${randomCode(10)}` };
  },
  capabilities: PROVIDER_CAPS.demo,
  async authorizeInstallments(token, total, n) {
    if (!DEMO_TOKEN.test(token)) return { status: 'error', ref: '', reason: 'Cartão não autorizado: token inválido' };
    if (n > (PROVIDER_CAPS.demo.max_installments ?? 0)) return { status: 'error', ref: '', reason: 'Quantidade de parcelas não aceita pelo provedor' };
    if (token.startsWith('demo_decline_')) return { status: 'declined', ref: `SIM-${randomCode(10)}`, reason: 'Transação não autorizada pelo emissor do cartão' };
    if (token.startsWith('demo_nolimit_')) return { status: 'insufficient_limit', ref: `SIM-${randomCode(10)}`, reason: `Limite insuficiente para ${fmtBRL(total)}` };
    return { status: 'approved', ref: `SIM-${randomCode(10)}` };
  },
  async refundCard(ref) { return { ok: ref.startsWith('SIM-'), ref: `SIM-EST-${randomCode(8)}` }; },
  async issueBoleto(amount, due) {
    // Linha digitável fictícia (banco 000 inexistente): não pode ser paga em nenhum banco.
    const v = String(amount).padStart(10, '0'); const d = due.replace(/\D/g, '').slice(0, 8).padEnd(8, '0');
    const r = Array.from({ length: 21 }, () => String(Math.floor(Math.random() * 10))).join('');
    const n = `00000${r}${d}${v}`.slice(0, 47).padEnd(47, '0');
    const line = `${n.slice(0, 5)}.${n.slice(5, 10)} ${n.slice(10, 15)}.${n.slice(15, 21)} ${n.slice(21, 26)}.${n.slice(26, 32)} ${n.slice(32, 33)} ${n.slice(33)}`;
    return { line, ref: `SIM-${randomCode(10)}` };
  },
  async issuePix(amount, txid, description) {
    // Chave fictícia em domínio reservado (.invalid): o código não pode ser pago em nenhum banco.
    return { payload: buildPixPayload({ key: 'pix-demonstracao@rastrek.invalid', name: 'DEMONSTRACAO SEM VALOR', city: 'IBOTIRAMA', amountCents: amount, txid, description }), ref: `SIM-${txid}` };
  },
};

/**
 * Banco Efí — somente a interface. Antes de ativar: contrato com o banco, credenciais guardadas como segredo do
 * servidor, conferência da compatibilidade (assinatura recorrente no cartão com token gerado no navegador, boleto
 * com vencimento e 2ª via, aviso de pagamento por webhook) e autorização do proprietário. O aviso de pagamento
 * real chamará gateway_confirm_payment(p_simulated = false), que continua bloqueado no banco (gateway_live).
 */
export const efiGateway: PaymentGateway = {
  name: 'efi', simulated: false,
  async chargeCard() { throw new HttpError(503, 'Integração com o Banco Efí ainda não ativada'); },
  async issueBoleto() { throw new HttpError(503, 'Integração com o Banco Efí ainda não ativada'); },
  async issuePix() { throw new HttpError(503, 'Integração com o Banco Efí ainda não ativada'); },
  capabilities: PROVIDER_CAPS.efi,
  async authorizeInstallments() { throw new HttpError(503, 'Integração com o Banco Efí ainda não ativada'); },
  async refundCard() { throw new HttpError(503, 'Integração com o Banco Efí ainda não ativada'); },
};

export async function tenantIsDemo(tenantId: string) {
  return !!((await db().from('tenants').select('is_demo').eq('id', tenantId).maybeSingle()).data as any)?.is_demo;
}
/** Somente a empresa de demonstração (tenants.is_demo) usa o provedor simulado; as demais seguem bloqueadas. */
export async function gatewayFor(tenantId: string): Promise<PaymentGateway> {
  const t = (await db().from('tenants').select('is_demo').eq('id', tenantId).maybeSingle()).data as any;
  if (t?.is_demo) return demoGateway;
  throw new HttpError(403, 'Pagamentos online bloqueados até a integração financeira ser autorizada.');
}
export async function paymentSettings(tenantId: string): Promise<PaymentSettings & { due_days: number[] }> {
  const s = (await db().from('tenant_settings').select('payment_settings,due_days').eq('tenant_id', tenantId).single()).data as any;
  return { ...normalizePaymentSettings(s?.payment_settings), due_days: s?.due_days ?? [1, 5, 10, 15, 20, 25, 30] };
}

const addDays = (iso: string, n: number) => new Date(Date.parse(iso.slice(0, 10) + 'T12:00:00Z') + n * 86400000).toISOString().slice(0, 10);
const today = () => new Date(Date.now() - 3 * 3600000).toISOString().slice(0, 10); // America/Bahia
const dateOf = (v: any) => (v == null ? null : typeof v === 'string' ? v.slice(0, 10) : new Date(v).toISOString().slice(0, 10));

async function confirm(gw: PaymentGateway, paymentId: string, ref: string) {
  const r = await db().rpc('gateway_confirm_payment', { p_payment: paymentId, p_ref: ref, p_simulated: gw.simulated });
  if (r.error) throw new HttpError(500, r.error.message);
}

/** Cobra uma parcela no cartão da assinatura, registra a tentativa e agenda nova tentativa em caso de recusa. */
export async function chargePayment(pay: any, sub: any, gw: PaymentGateway, ps: PaymentSettings, asOf = today()): Promise<ChargeResult> {
  const sb = db();
  const amount = Number(pay.amount_cents);
  const res: ChargeResult = amount <= 0 ? { status: 'approved', ref: 'SEM-VALOR' }
    : await gw.chargeCard(sub.card_token, amount, `${pay.kind === 'adhesion' ? 'Adesão' : `Mensalidade ${pay.installment}`}`);
  must(await sb.from('payment_attempts').insert({ tenant_id: pay.tenant_id, payment_id: pay.id, subscription_id: sub.id, method: 'cartao', amount_cents: amount,
    status: res.status, reason: res.reason ?? null, provider_ref: res.ref || null, simulated: gw.simulated }));
  const attempts = Number(pay.attempts ?? 0) + 1;
  if (res.status === 'approved') {
    must(await sb.from('payments').update({ attempts, method: 'cartao' }).eq('id', pay.id));
    await confirm(gw, pay.id, res.ref);
    if (pay.kind === 'monthly' && (sub.status !== 'active' || sub.failed_count)) must(await sb.from('payment_subscriptions').update({ status: 'active', failed_count: 0, last_failure_reason: null, updated_at: new Date().toISOString(),
      ...(sub.authorized_at ? {} : { authorized_at: new Date().toISOString() }) }).eq('id', sub.id));
    return res;
  }
  const exhausted = attempts >= ps.retry.max_attempts;
  must(await sb.from('payments').update({ attempts, last_attempt_status: res.status, last_attempt_at: new Date().toISOString(), last_attempt_reason: res.reason ?? null,
    next_retry_at: exhausted ? null : addDays(asOf, ps.retry.interval_days) }).eq('id', pay.id));
  const failed = Number(sub.failed_count ?? 0) + 1;
  must(await sb.from('payment_subscriptions').update({ failed_count: failed, last_failure_reason: res.reason ?? null, updated_at: new Date().toISOString(),
    ...(pay.kind === 'monthly' && exhausted ? { status: 'past_due' } : {}) }).eq('id', sub.id));
  const what = pay.kind === 'adhesion' ? 'adesão' : `mensalidade ${pay.installment}`;
  await logEvent(pay.tenant_id, pay.quote_id, 'payment_declined', `Cartão recusado (${what}, tentativa ${attempts}): ${res.reason ?? 'sem motivo informado'}${gw.simulated ? ' — SIMULAÇÃO' : ''}`,
    { payment_id: pay.id, attempts, next_retry_at: exhausted ? null : addDays(asOf, ps.retry.interval_days) }, 'system');
  if (pay.kind === 'monthly') await notify(pay.tenant_id, 'payment_declined', exhausted ? 'Cobrança recusada — tentativas esgotadas' : 'Cobrança no cartão recusada',
    `${what} de ${fmtBRL(amount)}: ${exhausted ? 'cliente precisa atualizar o cartão ou pagar por outra forma.' : `nova tentativa em ${addDays(asOf, ps.retry.interval_days).split('-').reverse().join('/')}.`}`, '/admin/formas-pagamento');
  return res;
}

export interface CardInput { token: string; brand: string; last4: string; exp_month: number; exp_year: number; holder: string }
export function parseCard(b: any): CardInput {
  const card = b?.card ?? {};
  const token = typeof card.token === 'string' ? card.token.trim() : '';
  const out = { token, brand: BRAND_LABEL[card.brand] ? card.brand : 'outra', last4: String(card.last4 ?? ''), exp_month: Math.trunc(Number(card.exp_month)),
    exp_year: Math.trunc(Number(card.exp_year)), holder: typeof card.holder === 'string' ? card.holder.trim().toUpperCase().slice(0, 60) : '' };
  // Nunca aceita número de cartão: somente token do provedor, bandeira e 4 últimos dígitos.
  if (!token || token.length > 120 || /\d{12,}/.test(token) || /\d{12,}/.test(JSON.stringify(b ?? {}))) throw new HttpError(422, 'Dados do cartão inválidos');
  if (!/^\d{4}$/.test(out.last4) || !(out.exp_month >= 1 && out.exp_month <= 12) || !(out.exp_year >= 2024 && out.exp_year <= 2100) || out.holder.length < 3) throw new HttpError(422, 'Dados do cartão inválidos');
  return out;
}

/** Cadastra/atualiza o cartão da assinatura. */
export async function saveCard(q: any, card: CardInput, gw: PaymentGateway) {
  const sb = db(); const now = new Date().toISOString();
  const cur = (await sb.from('payment_subscriptions').select('*').eq('quote_id', q.id).maybeSingle()).data as any;
  const row = { card_token: card.token, card_brand: card.brand, card_last4: card.last4, card_exp_month: card.exp_month, card_exp_year: card.exp_year, card_holder: card.holder,
    card_updated_at: now, provider: gw.name, simulated: gw.simulated, updated_at: now };
  if (cur) { must(await sb.from('payment_subscriptions').update(row).eq('id', cur.id)); return { ...cur, ...row }; }
  return must(await sb.from('payment_subscriptions').insert({ ...row, tenant_id: q.tenant_id, quote_id: q.id, customer_id: q.customer_id, method: 'cartao', status: 'pending' }).select('*').single()) as any;
}

/** Adesão no cartão à vista: cobra somente a adesão. O cartão fica guardado como token (pode ser reutilizado no parcelado). */
export async function authorizeCard(q: any, card: CardInput) {
  const sb = db(); const gw = await gatewayFor(q.tenant_id); const ps = await paymentSettings(q.tenant_id);
  const pay = (await sb.from('payments').select('*').eq('quote_id', q.id).eq('kind', 'adhesion').maybeSingle()).data as any;
  if (!pay || !['awaiting', 'rejected'].includes(pay.status)) throw new HttpError(409, 'Pagamento da adesão indisponível');
  const sub = await saveCard(q, card, gw);
  const res = await chargePayment(pay, sub, gw, ps);
  if (res.status !== 'approved') throw new HttpError(402, `${res.reason ?? 'Pagamento não autorizado'}. Confira os dados ou use outro cartão.`);
  must(await sb.from('payment_subscriptions').update({ authorized_at: new Date().toISOString() }).eq('id', sub.id));
  await logEvent(q.tenant_id, q.id, 'card_authorized', `Adesão paga no cartão à vista: ${BRAND_LABEL[card.brand]} final ${card.last4}${gw.simulated ? ' (SIMULAÇÃO)' : ''}`, { last4: card.last4 });
  await notify(q.tenant_id, 'payment_ok', 'Adesão paga no cartão', `${q.company_name || q.contact_name} — ${q.code}${gw.simulated ? ' (simulação)' : ''}`, `/admin/orcamentos/${q.id}`);
  return { ok: true };
}

/** Modelo parcelado: não existe cartão de cobrança recorrente para trocar. Um novo cartão é usado em nova autorização do parcelado. */
export async function updateCard(_q: any, _card: CardInput): Promise<never> {
  throw new HttpError(409, 'As mensalidades no cartão são parceladas de uma vez: não há cobrança recorrente para trocar o cartão. Fale com a equipe Rastrek.');
}

// ===================== Mensalidades no cartão parcelado =====================
const activePlan = async (quoteId: string) => (await db().from('card_installment_plans').select('*').eq('quote_id', quoteId).in('status', ['authorized', 'partially_refunded']).maybeSingle()).data as any;

/** Valores do parcelado para a contratação (o cliente vê antes de autorizar). */
export async function cardPlanFor(q: any, monthlyCents?: number) {
  const ps = await paymentSettings(q.tenant_id); let caps: ProviderCaps | null = null;
  try { caps = (await gatewayFor(q.tenant_id)).capabilities; } catch { caps = null; }
  return cardPlanQuote(monthlyCents ?? Number(q.monthly_total_cents ?? 0), Number(q.term_months), caps, ps.card_plan);
}

/**
 * Autorização do parcelado, depois da adesão confirmada: uma única compra no valor integral das mensalidades pagas.
 * Recusa ou limite insuficiente: o cliente pode tentar outro cartão ou escolher boleto/PIX. Nunca autoriza duas vezes.
 */
export async function authorizeCardPlan(q: any, card: CardInput | null) {
  const sb = db(); const gw = await gatewayFor(q.tenant_id); const ps = await paymentSettings(q.tenant_id);
  if (q.payment_method !== 'cartao') throw new HttpError(409, 'As mensalidades não estão no cartão');
  if (q.payment_status !== 'approved') throw new HttpError(409, 'Pague a adesão antes de autorizar as mensalidades');
  if (await activePlan(q.id)) throw new HttpError(409, 'As mensalidades já estão autorizadas no cartão');
  const fresh = (await sb.from('quotes').select('monthly_total_cents,term_months').eq('id', q.id).single()).data as any;
  const plan = cardPlanQuote(Number(fresh.monthly_total_cents), Number(fresh.term_months), gw.capabilities, ps.card_plan);
  if (!plan.ok) throw new HttpError(409, `${plan.reason}. Escolha boleto ou PIX para as mensalidades.`);
  let use = card;
  if (!use) { // mesmo cartão da adesão (token guardado no servidor)
    const sub = (await sb.from('payment_subscriptions').select('card_token,card_brand,card_last4,card_exp_month,card_exp_year,card_holder').eq('quote_id', q.id).maybeSingle()).data as any;
    if (!sub?.card_token) throw new HttpError(422, 'Informe o cartão');
    use = { token: sub.card_token, brand: sub.card_brand, last4: sub.card_last4, exp_month: sub.card_exp_month, exp_year: sub.card_exp_year, holder: sub.card_holder };
  }
  const res = await gw.authorizeInstallments(use.token, plan.total_cents, plan.installments, `Mensalidades ${q.code} (${plan.installments}x)`);
  const row = { tenant_id: q.tenant_id, quote_id: q.id, status: res.status === 'approved' ? 'authorized' : res.status, installments: plan.installments, installment_cents: plan.installment_cents, total_cents: plan.total_cents,
    fee_cents: plan.fee_cents, net_cents: plan.net_cents, term_months: Number(fresh.term_months), first_installment_days: gw.capabilities.first_installment_days, provider: gw.name,
    provider_ref: res.ref || null, reason: res.reason ?? null, card_token: res.status === 'approved' ? use.token : null, card_brand: use.brand, card_last4: use.last4,
    authorized_at: res.status === 'approved' ? new Date().toISOString() : null, simulated: gw.simulated };
  const ins = await sb.from('card_installment_plans').insert(row).select('id').single();
  if (ins.error) { if (ins.error.code === '23505') throw new HttpError(409, 'As mensalidades já estão autorizadas no cartão'); throw new HttpError(500, ins.error.message); }
  if (res.status !== 'approved') {
    await logEvent(q.tenant_id, q.id, 'card_plan_declined', `Parcelado não autorizado (${BRAND_LABEL[use.brand] ?? 'cartão'} final ${use.last4}): ${res.reason ?? 'recusado'}${gw.simulated ? ' — SIMULAÇÃO' : ''}`, { status: res.status }, 'system');
    throw new HttpError(402, `${res.reason ?? 'Pagamento não autorizado'}. Tente outro cartão ou escolha boleto ou PIX para as mensalidades.`);
  }
  const r = await sb.rpc('gateway_card_plan_authorized', { p_plan: (ins.data as any).id });
  if (r.error) throw new HttpError(500, r.error.message);
  await notify(q.tenant_id, 'payment_ok', 'Mensalidades autorizadas no cartão', `${q.company_name || q.contact_name} — ${q.code}: ${plan.installments}x ${fmtBRL(plan.installment_cents)}${gw.simulated ? ' (simulação)' : ''}. Instalação liberada.`, `/admin/orcamentos/${q.id}`);
  return { ok: true, installments: plan.installments, installment_cents: plan.installment_cents, total_cents: plan.total_cents };
}

/** Estorno parcial/total do parcelado (cancelamento de veículo ou do contrato), processado pelo financeiro. Só o valor pedido e ainda não estornado. */
export async function refundCardPlan(tenantId: string, planId: string, by: string) {
  const sb = db(); const gw = await gatewayFor(tenantId);
  const pl = (await sb.from('card_installment_plans').select('*').eq('id', planId).eq('tenant_id', tenantId).maybeSingle()).data as any;
  if (!pl || !['authorized', 'partially_refunded'].includes(pl.status)) throw new HttpError(409, 'Parcelamento sem estorno disponível');
  const amount = Math.min(Number(pl.refund_requested_cents) - Number(pl.refunded_cents), Number(pl.total_cents) - Number(pl.refunded_cents));
  if (amount <= 0) throw new HttpError(409, 'Nenhum estorno pendente');
  const r = await gw.refundCard(pl.provider_ref, amount);
  if (!r.ok) throw new HttpError(502, r.reason ?? 'Estorno recusado pelo provedor');
  const refunded = Number(pl.refunded_cents) + amount; const full = refunded >= Number(pl.total_cents);
  // Atualização condicionada ao valor lido: dois cliques simultâneos não estornam duas vezes.
  const up = must(await sb.from('card_installment_plans').update({ refunded_cents: refunded, status: full ? 'refunded' : 'partially_refunded' }).eq('id', pl.id).eq('refunded_cents', pl.refunded_cents).select('id')) as any[];
  if (!up.length) throw new HttpError(409, 'Estorno já processado');
  await logEvent(tenantId, pl.quote_id, 'card_plan_refund', `Estorno ${full ? 'total' : 'parcial'} no cartão: ${fmtBRL(amount)} (${by})${gw.simulated ? ' — SIMULAÇÃO' : ''}`, { plan_id: pl.id, amount }, 'staff');
  return { ok: true, refunded_cents: amount, status: full ? 'refunded' : 'partially_refunded' };
}

/** Emite (ou reemite, como 2ª via) o boleto de uma parcela. */
export async function issueBoleto(q: any, pay: any, gw: PaymentGateway) {
  const sb = db();
  const customer = q.customer_id ? (await sb.from('customers').select('name,document').eq('id', q.customer_id).maybeSingle()).data as any : null;
  const due = dateOf(pay.due_date) ?? addDays(today(), 3);
  const vencido = due < today();
  const r = await gw.issueBoleto(Number(pay.amount_cents), vencido ? addDays(today(), 2) : due, { name: customer?.name ?? q.contact_name, document: customer?.document ?? '' });
  const reissue = !!pay.boleto_line;
  must(await sb.from('payments').update({ method: 'boleto', boleto_line: r.line, boleto_issued_at: new Date().toISOString(), provider_ref: r.ref, ...(vencido ? { due_date: addDays(today(), 2) } : !pay.due_date ? { due_date: due } : {}) }).eq('id', pay.id));
  must(await sb.from('payment_attempts').insert({ tenant_id: pay.tenant_id, payment_id: pay.id, method: 'boleto', amount_cents: Number(pay.amount_cents), status: 'issued',
    reason: reissue ? '2ª via' : null, provider_ref: r.ref, simulated: gw.simulated }));
  await logEvent(pay.tenant_id, pay.quote_id, 'boleto_issued', `${reissue ? '2ª via do boleto' : 'Boleto emitido'} — ${pay.kind === 'adhesion' ? 'adesão' : `mensalidade ${pay.installment}`} ${fmtBRL(Number(pay.amount_cents))}${gw.simulated ? ' (SIMULAÇÃO)' : ''}`, { payment_id: pay.id }, 'system');
  return { line: r.line, due_date: vencido ? addDays(today(), 2) : due };
}

/** Gera (ou reapresenta) a cobrança PIX de uma parcela: QR Code e Copia e Cola com txid próprio para a baixa automática. */
export async function issuePix(pay: any, gw: PaymentGateway) {
  if (pay.pix_payload && pay.status === 'awaiting') return { payload: pay.pix_payload as string };
  const txid = (pay.txid || `RK${String(pay.id).replace(/-/g, '')}`).replace(/[^A-Za-z0-9]/g, '').slice(0, 25);
  const r = await gw.issuePix(Number(pay.amount_cents), txid, pay.kind === 'adhesion' ? 'Adesao Rastrek' : `Mensalidade ${pay.installment}`);
  must(await db().from('payments').update({ method: 'pix', pix_payload: r.payload, pix_issued_at: new Date().toISOString(), provider_ref: r.ref, txid }).eq('id', pay.id));
  must(await db().from('payment_attempts').insert({ tenant_id: pay.tenant_id, payment_id: pay.id, method: 'pix', amount_cents: Number(pay.amount_cents), status: 'issued', provider_ref: r.ref, simulated: gw.simulated }));
  await logEvent(pay.tenant_id, pay.quote_id, 'pix_issued', `Cobrança PIX gerada — ${pay.kind === 'adhesion' ? 'adesão' : `mensalidade ${pay.installment}`} ${fmtBRL(Number(pay.amount_cents))}${gw.simulated ? ' (SIMULAÇÃO)' : ''}`, { payment_id: pay.id }, 'system');
  return { payload: r.payload };
}

/** Cobrança automática da adesão logo após o aceite, em qualquer modalidade (cartão: aguardando a autorização do cartão). */
export async function issueAdhesion(q: any, pay: any) {
  let gw: PaymentGateway; try { gw = await gatewayFor(q.tenant_id); } catch { return null; } // sem provedor: conferência manual
  if (pay.method === 'boleto') return issueBoleto(q, pay, gw);
  if (pay.method === 'pix') return issuePix(pay, gw);
  return null;
}

const DUNNING_LABEL = { notice: 'aviso de atraso', suspension: 'serviço apto à suspensão (cláusula 6.2, com comunicação prévia)', rescission: 'rescisão possível (cláusula 6.3, mediante notificação)' } as const;
/** Régua de inadimplência (minuta V3, cláusula 6): registra o estágio e avisa a equipe. Não bloqueia o veículo (6.5) nem rescinde sozinha. */
async function dunning(tenantId: string, ps: PaymentSettings, asOf: string) {
  const late = must(await db().from('payments').select('id,tenant_id,quote_id,kind,installment,amount_cents,due_date,dunning_stage').eq('tenant_id', tenantId).eq('status', 'awaiting')
    .lt('due_date', addDays(asOf, -ps.dunning.notice_days + 1)).limit(5000)) as any[];
  const order = ['notice', 'suspension', 'rescission'] as const; let changed = 0;
  for (const p of late) {
    const days = Math.round((Date.parse(asOf) - Date.parse(dateOf(p.due_date)!)) / 86400000);
    const stage = days >= ps.dunning.rescind_days ? 'rescission' : days >= ps.dunning.suspend_days ? 'suspension' : days >= ps.dunning.notice_days ? 'notice' : null;
    if (!stage || (p.dunning_stage && order.indexOf(p.dunning_stage) >= order.indexOf(stage))) continue;
    must(await db().from('payments').update({ dunning_stage: stage }).eq('id', p.id)); changed++;
    const what = p.kind === 'adhesion' ? 'adesão' : `mensalidade ${p.installment}`;
    await logEvent(tenantId, p.quote_id, `dunning_${stage}`, `Inadimplência: ${what} ${fmtBRL(Number(p.amount_cents))} com ${days} dia(s) de atraso — ${DUNNING_LABEL[stage]}`, { payment_id: p.id, days }, 'system');
    if (stage !== 'notice') await notify(tenantId, 'payment_overdue', stage === 'suspension' ? 'Inadimplência: suspensão possível' : 'Inadimplência: rescisão possível',
      `${what} vencida há ${days} dias (${fmtBRL(Number(p.amount_cents))}). ${DUNNING_LABEL[stage]}.`, `/admin/orcamentos/${p.quote_id}`);
    if (stage === 'suspension') must(await db().from('payment_subscriptions').update({ status: 'past_due', updated_at: new Date().toISOString() }).eq('quote_id', p.quote_id).neq('status', 'cancelled'));
  }
  return changed;
}

/** Rotina diária: emite os boletos e PIX do período e aplica a régua de inadimplência. Cartão: parcelado de uma vez, nada é cobrado aqui. */
export async function runBilling(tenantId: string, asOf = today()) {
  const sb = db(); const gw = await gatewayFor(tenantId); const ps = await paymentSettings(tenantId);
  const open = must(await sb.from('payments').select('*').eq('tenant_id', tenantId).eq('kind', 'monthly').eq('status', 'awaiting')
    .lte('due_date', addDays(asOf, ps.boleto_days_before)).order('due_date').limit(5000)) as any[];
  const card: any[] = []; // sem cobrança recorrente no cartão: as mensalidades do cartão estão no parcelamento (status card_plan)
  const boleto = open.filter((p) => p.method === 'boleto' && !p.boleto_line);
  const pix = open.filter((p) => p.method === 'pix' && !p.pix_payload);
  const quoteIds = [...new Set([...card, ...boleto].map((p) => p.quote_id))];
  const subs = quoteIds.length ? (must(await sb.from('payment_subscriptions').select('*').in('quote_id', quoteIds)) as any[]) : [];
  const quotes = quoteIds.length ? (must(await sb.from('quotes').select('id,tenant_id,code,contact_name,company_name,customer_id').in('id', quoteIds)) as any[]) : [];
  const out = { as_of: asOf, charged: 0, approved: 0, declined: 0, boletos: 0, pix: 0, skipped: 0, dunning: 0, simulated: gw.simulated };
  for (const p of card) {
    const sub = subs.find((s) => s.quote_id === p.quote_id);
    if (!sub?.card_token || sub.status === 'cancelled') { out.skipped++; continue; }
    const r = await chargePayment(p, sub, gw, ps, asOf); out.charged++;
    if (r.status === 'approved') out.approved++; else out.declined++;
    Object.assign(sub, (await sb.from('payment_subscriptions').select('*').eq('id', sub.id).single()).data);
  }
  for (const p of boleto) { await issueBoleto(quotes.find((x) => x.id === p.quote_id), p, gw); out.boletos++; }
  for (const p of pix) { await issuePix(p, gw); out.pix++; }
  out.dunning = await dunning(tenantId, ps, asOf);
  return out;
}

/** Demonstração (painel): simula o aviso do banco de que um boleto ou PIX foi pago — passa pelo mesmo processamento do webhook. */
export async function simulateBoletoPaid(tenantId: string, paymentId: string) {
  await gatewayFor(tenantId);
  const p = (await db().from('payments').select('id,provider_ref,amount_cents,method,status,boleto_line,pix_payload').eq('id', paymentId).eq('tenant_id', tenantId).maybeSingle()).data as any;
  if (!p || !['boleto', 'pix'].includes(p.method) || p.status !== 'awaiting' || !(p.boleto_line || p.pix_payload)) throw new HttpError(409, 'Cobrança não está em aberto');
  return processProviderEvent('demo', { id: `painel-${randomCode(12)}`, type: 'payment.approved', provider_ref: p.provider_ref, amount_cents: Number(p.amount_cents) });
}

// ===================== Avisos do provedor (webhook) =====================
export interface ProviderEvent { id: string; type: 'payment.approved' | 'payment.refunded' | 'payment.failed'; provider_ref?: string; amount_cents?: number; reason?: string }
const secretFor = (provider: string) => (provider === 'demo' ? process.env.PAYMENT_WEBHOOK_SECRET_DEMO : process.env.PAYMENT_WEBHOOK_SECRET_EFI) ?? '';
export const signWebhook = (secret: string, raw: string) => createHmac('sha256', secret).update(raw).digest('hex');

/** Webhook autenticado: assinatura HMAC-SHA256 do corpo (cabeçalho x-signature). Sem segredo configurado, recusa tudo. */
export async function handleWebhook(provider: string, raw: string, signature: string | null) {
  if (provider !== 'demo' && provider !== 'efi') throw new HttpError(404, 'Provedor desconhecido');
  if (provider === 'efi') throw new HttpError(503, 'Integração com o Banco Efí ainda não ativada');
  const secret = secretFor(provider);
  if (!secret) throw new HttpError(503, 'Webhook não configurado');
  const want = Buffer.from(signWebhook(secret, raw)); const got = Buffer.from(String(signature ?? '').replace(/^sha256=/, ''));
  if (want.length !== got.length || !timingSafeEqual(want, got)) throw new HttpError(401, 'Assinatura inválida');
  let ev: any; try { ev = JSON.parse(raw); } catch { throw new HttpError(400, 'Corpo inválido'); }
  if (typeof ev?.id !== 'string' || !ev.id || !['payment.approved', 'payment.refunded', 'payment.failed'].includes(ev.type)) throw new HttpError(422, 'Evento inválido');
  return processProviderEvent(provider, ev);
}

/** Processa um aviso do provedor uma única vez; o valor precisa conferir com a cobrança. */
export async function processProviderEvent(provider: 'demo' | 'efi', ev: ProviderEvent) {
  const sb = db();
  const pay = ev.provider_ref ? (await sb.from('payments').select('*').eq('provider_ref', String(ev.provider_ref).slice(0, 80)).limit(1).maybeSingle()).data as any : null;
  if (!pay) throw new HttpError(404, 'Cobrança não encontrada');
  const gw = await gatewayFor(pay.tenant_id); // demo: somente empresa de demonstração
  if (gw.name !== provider) throw new HttpError(403, 'Provedor não corresponde à empresa');
  const ins = await sb.from('payment_webhook_events').insert({ tenant_id: pay.tenant_id, provider, event_id: String(ev.id).slice(0, 120), type: ev.type, payment_id: pay.id, outcome: 'processing', simulated: gw.simulated });
  if (ins.error) { if (ins.error.code === '23505') return { ok: true, duplicate_event: true }; throw new HttpError(500, ins.error.message); }
  const done = async (outcome: string) => { must(await sb.from('payment_webhook_events').update({ outcome }).eq('provider', provider).eq('event_id', String(ev.id).slice(0, 120))); return { ok: true, outcome }; };
  if (ev.amount_cents != null && Number(ev.amount_cents) !== Number(pay.amount_cents)) {
    await notify(pay.tenant_id, 'payment_mismatch', 'Aviso de pagamento com valor diferente', `Cobrança ${fmtBRL(Number(pay.amount_cents))}, aviso ${fmtBRL(Number(ev.amount_cents))}. Conferir manualmente.`, `/admin/orcamentos/${pay.quote_id}`);
    return done('amount_mismatch');
  }
  if (ev.type === 'payment.approved') {
    if (pay.status === 'approved') { // pago duas vezes (ex.: boleto e PIX da mesma parcela): não confirma de novo, avisa para estorno
      must(await sb.from('payment_attempts').insert({ tenant_id: pay.tenant_id, payment_id: pay.id, method: pay.method ?? 'pix', amount_cents: Number(pay.amount_cents), status: 'duplicate', provider_ref: pay.provider_ref, simulated: gw.simulated }));
      await notify(pay.tenant_id, 'payment_duplicate', 'Pagamento em duplicidade', `Parcela já paga recebeu novo pagamento (${fmtBRL(Number(pay.amount_cents))}). Avaliar estorno.`, `/admin/orcamentos/${pay.quote_id}`);
      return done('duplicate_payment');
    }
    if (pay.status !== 'awaiting') return done(`ignored_${pay.status}`);
    must(await sb.from('payment_attempts').insert({ tenant_id: pay.tenant_id, payment_id: pay.id, method: pay.method ?? 'pix', amount_cents: Number(pay.amount_cents), status: 'approved', provider_ref: pay.provider_ref, simulated: gw.simulated }));
    await confirm(gw, pay.id, pay.provider_ref);
    return done('approved');
  }
  if (ev.type === 'payment.refunded') {
    const r = await sb.rpc('gateway_refund_payment', { p_payment: pay.id, p_ref: pay.provider_ref, p_simulated: gw.simulated });
    if (r.error) return done('refund_rejected');
    must(await sb.from('payment_attempts').insert({ tenant_id: pay.tenant_id, payment_id: pay.id, method: pay.method ?? 'pix', amount_cents: Number(pay.amount_cents), status: 'refunded', provider_ref: pay.provider_ref, simulated: gw.simulated }));
    await notify(pay.tenant_id, 'payment_refunded', 'Estorno confirmado', `${pay.kind === 'adhesion' ? 'Adesão' : `Mensalidade ${pay.installment}`} de ${fmtBRL(Number(pay.amount_cents))} estornada.`, `/admin/orcamentos/${pay.quote_id}`);
    return done('refunded');
  }
  must(await sb.from('payments').update({ last_attempt_status: 'declined', last_attempt_at: new Date().toISOString(), last_attempt_reason: String(ev.reason ?? 'Pagamento não concluído').slice(0, 200) }).eq('id', pay.id));
  return done('failed_recorded');
}

// ===================== Troca da forma das mensalidades =====================
/** Antes da autorização do parcelado (ex.: limite insuficiente), as mensalidades podem passar para boleto ou PIX. O preço é recalculado na proposta. */
export const hasActiveCardPlan = async (quoteId: string) => !!(await activePlan(quoteId));
/** Libera a instalação quando a adesão já foi paga e as mensalidades não dependem mais de autorização no cartão. */
export async function releaseInstallation(q: any) {
  const r = await db().rpc('gateway_release_installation', { p_quote: q.id });
  if (r.error) throw new HttpError(500, r.error.message);
}
