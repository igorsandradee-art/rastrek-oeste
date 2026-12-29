// Cobrança recorrente: cartão (token do provedor), boleto e confirmação de pagamentos.
// Provedores: "demo" (empresa de demonstração, nada é movimentado) e "efi" (interface preparada, NÃO conectada).
import { db, HttpError, must, randomCode, logEvent, notify } from './core';
import { normalizePaymentSettings, BRAND_LABEL, type PaymentSettings } from '../../../src/shared/payments';
import { fmtBRL } from '../../../src/shared/money';

export interface ChargeResult { status: 'approved' | 'declined' | 'error'; ref: string; reason?: string }
export interface BoletoResult { line: string; ref: string }
export interface PaymentGateway {
  name: 'demo' | 'efi';
  simulated: boolean;
  /** Cobra um valor no cartão representado pelo token do provedor (nunca o número do cartão). */
  chargeCard(token: string, amountCents: number, description: string): Promise<ChargeResult>;
  /** Emite um boleto (ou a 2ª via) com vencimento e pagador. */
  issueBoleto(amountCents: number, dueDate: string, payer: { name: string; document: string }): Promise<BoletoResult>;
}

const DEMO_TOKEN = /^demo_(ok|decline)_[a-z0-9]{8,64}$/;
/** Provedor de demonstração: respostas simuladas, sem movimentação financeira. Token "demo_decline_*" = recusa do emissor. */
export const demoGateway: PaymentGateway = {
  name: 'demo', simulated: true,
  async chargeCard(token) {
    if (!DEMO_TOKEN.test(token)) return { status: 'error', ref: '', reason: 'Cartão não autorizado: token inválido' };
    if (token.startsWith('demo_decline_')) return { status: 'declined', ref: `SIM-${randomCode(10)}`, reason: 'Transação não autorizada pelo emissor do cartão' };
    return { status: 'approved', ref: `SIM-${randomCode(10)}` };
  },
  async issueBoleto(amount, due) {
    // Linha digitável fictícia (banco 000 inexistente): não pode ser paga em nenhum banco.
    const v = String(amount).padStart(10, '0'); const d = due.replace(/\D/g, '').slice(0, 8).padEnd(8, '0');
    const r = Array.from({ length: 21 }, () => String(Math.floor(Math.random() * 10))).join('');
    const n = `00000${r}${d}${v}`.slice(0, 47).padEnd(47, '0');
    const line = `${n.slice(0, 5)}.${n.slice(5, 10)} ${n.slice(10, 15)}.${n.slice(15, 21)} ${n.slice(21, 26)}.${n.slice(26, 32)} ${n.slice(32, 33)} ${n.slice(33)}`;
    return { line, ref: `SIM-${randomCode(10)}` };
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
    if (sub.status !== 'active' || sub.failed_count) must(await sb.from('payment_subscriptions').update({ status: 'active', failed_count: 0, last_failure_reason: null, updated_at: new Date().toISOString(),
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

/** Contratação no cartão: cadastra o cartão e cobra a adesão. A recusa não ativa a assinatura. */
export async function authorizeCard(q: any, card: CardInput) {
  const sb = db(); const gw = await gatewayFor(q.tenant_id); const ps = await paymentSettings(q.tenant_id);
  const pay = (await sb.from('payments').select('*').eq('quote_id', q.id).eq('kind', 'adhesion').maybeSingle()).data as any;
  if (!pay || !['awaiting', 'rejected'].includes(pay.status)) throw new HttpError(409, 'Pagamento da adesão indisponível');
  const sub = await saveCard(q, card, gw);
  const res = await chargePayment(pay, sub, gw, ps);
  if (res.status !== 'approved') throw new HttpError(402, `${res.reason ?? 'Pagamento não autorizado'}. Confira os dados ou use outro cartão.`);
  must(await sb.from('payment_subscriptions').update({ status: 'active', authorized_at: new Date().toISOString() }).eq('id', sub.id));
  await logEvent(q.tenant_id, q.id, 'card_authorized', `Cartão ${BRAND_LABEL[card.brand]} final ${card.last4} autorizado para cobrança recorrente${gw.simulated ? ' (SIMULAÇÃO)' : ''}`, { last4: card.last4 });
  await notify(q.tenant_id, 'payment_ok', 'Adesão paga no cartão', `${q.company_name || q.contact_name} — ${q.code}${gw.simulated ? ' (simulação)' : ''}`, `/admin/orcamentos/${q.id}`);
  return { ok: true };
}

/** Atualização segura do cartão: troca o token e tenta de novo as mensalidades recusadas e vencidas. */
export async function updateCard(q: any, card: CardInput) {
  const sb = db(); const gw = await gatewayFor(q.tenant_id); const ps = await paymentSettings(q.tenant_id);
  const cur = (await sb.from('payment_subscriptions').select('id').eq('quote_id', q.id).maybeSingle()).data;
  if (!cur) throw new HttpError(409, 'Nenhum cartão cadastrado nesta contratação');
  const sub = await saveCard(q, card, gw);
  await logEvent(q.tenant_id, q.id, 'card_updated', `Cartão atualizado: ${BRAND_LABEL[card.brand]} final ${card.last4}`, { last4: card.last4 });
  const asOf = today();
  const due = (must(await sb.from('payments').select('*').eq('quote_id', q.id).eq('kind', 'monthly').eq('status', 'awaiting').lte('due_date', asOf)) as any[])
    .filter((p) => p.last_attempt_status === 'declined' || p.last_attempt_status === 'error');
  let approved = 0, declined = 0; let s = sub;
  for (const p of due) {
    const r = await chargePayment(p, s, gw, ps, asOf);
    if (r.status === 'approved') approved++; else declined++;
    s = (await sb.from('payment_subscriptions').select('*').eq('id', sub.id).single()).data as any;
  }
  return { ok: true, retried: due.length, approved, declined };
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

/** Rotina diária: cobra no cartão as parcelas vencidas (respeitando as novas tentativas) e emite os boletos do período. */
export async function runBilling(tenantId: string, asOf = today()) {
  const sb = db(); const gw = await gatewayFor(tenantId); const ps = await paymentSettings(tenantId);
  const open = must(await sb.from('payments').select('*').eq('tenant_id', tenantId).eq('kind', 'monthly').eq('status', 'awaiting')
    .lte('due_date', addDays(asOf, ps.boleto_days_before)).order('due_date').limit(5000)) as any[];
  const card = open.filter((p) => p.method === 'cartao' && dateOf(p.due_date)! <= asOf && Number(p.attempts) < ps.retry.max_attempts && (!p.next_retry_at || dateOf(p.next_retry_at)! <= asOf));
  const boleto = open.filter((p) => p.method === 'boleto' && !p.boleto_line);
  const quoteIds = [...new Set([...card, ...boleto].map((p) => p.quote_id))];
  const subs = quoteIds.length ? (must(await sb.from('payment_subscriptions').select('*').in('quote_id', quoteIds)) as any[]) : [];
  const quotes = quoteIds.length ? (must(await sb.from('quotes').select('id,tenant_id,code,contact_name,company_name,customer_id').in('id', quoteIds)) as any[]) : [];
  const out = { as_of: asOf, charged: 0, approved: 0, declined: 0, boletos: 0, skipped: 0, simulated: gw.simulated };
  for (const p of card) {
    const sub = subs.find((s) => s.quote_id === p.quote_id);
    if (!sub?.card_token || sub.status === 'cancelled') { out.skipped++; continue; }
    const r = await chargePayment(p, sub, gw, ps, asOf); out.charged++;
    if (r.status === 'approved') out.approved++; else out.declined++;
    Object.assign(sub, (await sb.from('payment_subscriptions').select('*').eq('id', sub.id).single()).data);
  }
  for (const p of boleto) { await issueBoleto(quotes.find((x) => x.id === p.quote_id), p, gw); out.boletos++; }
  return out;
}

/** Demonstração: simula o aviso do banco de que um boleto foi pago. */
export async function simulateBoletoPaid(tenantId: string, paymentId: string) {
  const gw = await gatewayFor(tenantId);
  const p = (await db().from('payments').select('*').eq('id', paymentId).eq('tenant_id', tenantId).maybeSingle()).data as any;
  if (!p || p.method !== 'boleto' || p.status !== 'awaiting' || !p.boleto_line) throw new HttpError(409, 'Boleto não está em aberto');
  must(await db().from('payment_attempts').insert({ tenant_id: tenantId, payment_id: p.id, method: 'boleto', amount_cents: Number(p.amount_cents), status: 'approved', provider_ref: p.provider_ref, simulated: gw.simulated }));
  await confirm(gw, p.id, p.provider_ref ?? `SIM-${randomCode(10)}`);
  return { ok: true };
}
