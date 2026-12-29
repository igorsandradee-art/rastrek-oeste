import { db, HttpError, must, newToken, sha256, randomCode, loadPricingConfig, str, optStr, logEvent, notify, rateLimit } from './core';
import { priceQuote, toPublic, channelFor, composeTier, normalizeSelection, selectionPlan, type Tier, type PlanKey, type Selection, type PublicQuote, type ManualOverride, type QuoteResult, type QuoteItemInput, type Channel } from '../../../src/shared/pricing';
import { normalizePhone, isCPF, isCNPJ, onlyDigits, isEmail, isPlate, normalizePlate, fmtDoc, fmtPhone } from '../../../src/shared/validators';
import { stageOf, needsPartnerValidation } from '../../../src/shared/flow';
import { renderContract, REQUIRED_FIELDS, canonicalJson } from '../../../src/shared/contract';
import { fmtBRL } from '../../../src/shared/money';
import { isPayMethod, enabledMethods, PAY_LABEL, ADHESION_LABEL, paymentTermsText, needsDueDay, type PayMethod } from '../../../src/shared/payments';
import { authorizeCard, updateCard, issueBoleto, issuePix, issueAdhesion, authorizeCardPlan, cardPlanFor, hasActiveCardPlan, releaseInstallation, gatewayFor, paymentSettings, parseCard, tenantIsDemo } from './billing';

type Tenant = { id: string; slug: string; name: string; code_prefix: string };
const PARTNER_LINKS = ['none', 'xgs', 'marte', 'combo'] as const;
const DAY = 86400000;

export interface CreateQuoteInput {
  customer_type: 'pf' | 'pj' | 'frota'; contact_name: string; company_name?: string; trade_name?: string; responsible_name?: string;
  document?: string; whatsapp: string; email?: string; city: string; partner_link: (typeof PARTNER_LINKS)[number];
  partner_offer_id?: string; term: number; selection?: Selection;
  items: { category_id: string; brand_id?: string; brand_name?: string; model_id?: string; model_name?: string; year?: number; quantity: number }[];
  consent: boolean; ref?: string; utm_source?: string; utm_medium?: string; utm_campaign?: string;
}

export function validateQuoteInput(b: any, opts: { requireYear?: boolean } = {}): CreateQuoteInput {
  const errors: string[] = [];
  const customer_type = b.customer_type;
  if (!['pf', 'pj', 'frota'].includes(customer_type)) errors.push('Tipo de cliente inválido');
  const contact_name = str(b.contact_name, 120);
  if (contact_name.length < 3) errors.push('Informe seu nome');
  const company_name = str(b.company_name, 160);
  if (customer_type !== 'pf' && company_name.length < 2) errors.push('Informe a razão social / empresa');
  const whatsapp = normalizePhone(str(b.whatsapp, 30));
  if (!whatsapp) errors.push('WhatsApp inválido');
  const city = str(b.city, 80);
  if (city.length < 2) errors.push('Informe a cidade');
  const document = onlyDigits(str(b.document, 20));
  if (document && !(document.length === 11 ? isCPF(document) : isCNPJ(document))) errors.push('CPF/CNPJ inválido');
  const email = str(b.email, 160);
  if (email && !isEmail(email)) errors.push('E-mail inválido');
  const partner_link = PARTNER_LINKS.includes(b.partner_link) ? b.partner_link : 'none';
  const term = Number(b.term);
  if (!Array.isArray(b.items) || b.items.length < 1 || b.items.length > 50) errors.push('Adicione de 1 a 50 linhas de veículos');
  const items = (Array.isArray(b.items) ? b.items : []).slice(0, 50).map((i: any) => ({
    category_id: str(i.category_id, 40), brand_id: optStr(i.brand_id, 40) ?? undefined, brand_name: optStr(i.brand_name, 60) ?? undefined,
    model_id: optStr(i.model_id, 40) ?? undefined, model_name: optStr(i.model_name, 80) ?? undefined,
    year: i.year ? Math.trunc(Number(i.year)) : undefined, quantity: Math.trunc(Number(i.quantity) || 0),
  }));
  if (items.some((i: any) => !i.category_id || i.quantity < 1 || i.quantity > 5000)) errors.push('Quantidade de veículos inválida');
  if (opts.requireYear && items.some((i: any) => !i.year)) errors.push('Informe o ano de cada veículo');
  if (items.some((i: any) => i.year && (i.year < 1950 || i.year > new Date().getFullYear() + 1))) errors.push('Ano do veículo inválido');
  if (b.consent !== true) errors.push('É necessário autorizar o uso dos dados para gerar a proposta');
  if (errors.length) throw new HttpError(422, errors.join('. '));
  return {
    customer_type, contact_name, company_name: company_name || undefined, trade_name: optStr(b.trade_name, 160) ?? undefined,
    responsible_name: optStr(b.responsible_name, 120) ?? undefined, document: document || undefined, whatsapp: whatsapp!, email: email || undefined,
    city, partner_link, partner_offer_id: optStr(b.partner_offer_id, 40) ?? undefined, term, items, consent: true,
    ref: optStr(b.ref, 40)?.toLowerCase() ?? undefined, utm_source: optStr(b.utm_source, 80) ?? undefined,
    utm_medium: optStr(b.utm_medium, 80) ?? undefined, utm_campaign: optStr(b.utm_campaign, 80) ?? undefined,
    selection: b.selection && typeof b.selection === 'object' ? parseSelection(b.selection) : undefined,
  };
}

function totalsFor(pr: QuoteResult, tier: PlanKey | null) {
  if (!tier) return { adhesion_total_cents: null, monthly_total_cents: null, contract_total_cents: null };
  const t = (pr.tiers as any)[tier];
  return { adhesion_total_cents: t.adhesion, monthly_total_cents: t.monthly, contract_total_cents: t.contractTotal };
}

type ManualOpts = { manualDiscountBp?: number; overrides?: ManualOverride[]; marginOverride?: boolean };
/**
 * Calcula a proposta no prazo pedido, os demais prazos (para a troca instantânea no navegador) e a combinação
 * de planos por veículo. É a validação definitiva: tudo que é gravado ou contratado passa por aqui.
 */
export function pricingBundle(cfg: any, items: QuoteItemInput[], channel: Channel, term: number, selection: Selection | null, manual?: ManualOpts, payMethod?: string | null) {
  const run = (t: number) => {
    const pr = priceQuote(cfg, { items, channel, term: t, manualDiscountBp: manual?.manualDiscountBp, overrides: manual?.overrides, payMethod });
    if (manual?.marginOverride) for (const k of ['essencial', 'premium'] as Tier[]) {
      const tr = pr.tiers[k];
      // Nunca libera condição com prejuízo: todas as linhas precisam de resultado positivo.
      if (tr.reason === 'below_margin' && tr.lines.length && tr.lines.every((l) => l.internal.unitResult > 0)) {
        tr.available = true; tr.reason = undefined; for (const l of tr.lines) l.internal.ok = true;
      }
    }
    return pr;
  };
  const pr = run(term);
  const pub = toPublic(pr) as PublicQuote;
  const special = !!(manual?.overrides?.length || manual?.manualDiscountBp || manual?.marginOverride);
  if (!special) {
    pub.byTerm = {};
    for (const t of cfg.allowedTerms as number[]) {
      const x = t === term ? pub : toPublic(run(t));
      pub.byTerm[String(t)] = { essencial: x.tiers.essencial, premium: x.tiers.premium, alternativeTerms: x.alternativeTerms };
    }
  }
  const sel = normalizeSelection(pr.tiers.essencial, pr.tiers.premium, selection);
  pub.selection = sel;
  pub.tiers.mixed = composeTier(pub.tiers.essencial, pub.tiers.premium, sel, term) as any;
  (pr.tiers as any).mixed = composeTier(pr.tiers.essencial, pr.tiers.premium, sel, term);
  return { pr, pub, sel, plan: selectionPlan(pr.tiers.essencial, pr.tiers.premium, sel) };
}

export async function createQuote(tenant: Tenant, input: CreateQuoteInput, meta: {
  ip_hash?: string; user_agent?: string; manual?: { user_id: string; manualDiscountBp?: number; overrides?: ManualOverride[]; marginOverride?: boolean; notes?: string };
}) {
  const sb = db();
  const needPartners = input.partner_link === 'none' ? [] : input.partner_link === 'combo' ? ['xgs', 'marte'] : [input.partner_link];
  const modelIds = input.items.map((i) => i.model_id).filter(Boolean) as string[];
  const brandIds = input.items.map((i) => i.brand_id).filter(Boolean) as string[];
  const empty = Promise.resolve({ data: [] as any[], error: null });
  const [cfg, models, brands, actPartners, offer] = await Promise.all([
    loadPricingConfig(tenant.id),
    modelIds.length ? sb.from('vehicle_models').select('id,name,brand_id,category_id,image_url').eq('tenant_id', tenant.id).in('id', modelIds) : empty,
    brandIds.length ? sb.from('vehicle_brands').select('id,name').eq('tenant_id', tenant.id).in('id', brandIds) : empty,
    needPartners.length ? sb.from('partners').select('slug').eq('tenant_id', tenant.id).eq('active', true).in('slug', needPartners) : empty,
    input.partner_offer_id && needPartners.length ? sb.from('partner_offers').select('name').eq('tenant_id', tenant.id).eq('id', input.partner_offer_id).maybeSingle() : Promise.resolve({ data: null, error: null }),
  ]);
  const s = cfg.settings;
  // Somente categorias ativas aceitam novas propostas (inativas ficam preservadas, mas fora da venda).
  const catIds = new Set(cfg.categories.filter((c: any) => c.active !== false).map((c) => c.id));
  if (input.items.some((i) => !catIds.has(i.category_id))) throw new HttpError(422, 'Categoria de veículo inválida');
  const term = cfg.allowedTerms.includes(input.term) ? input.term : s.default_term;

  const mMap = new Map((must(models as any) as any[]).map((m) => [m.id, m]));
  const bMap = new Map((must(brands as any) as any[]).map((b) => [b.id, b]));

  // Parceria só é aceita se o(s) parceiro(s) estiver(em) ativo(s) — ex.: Marte Track desativada não gera novas propostas.
  if (needPartners.length && (must(actPartners as any) as any[]).length !== needPartners.length) throw new HttpError(422, 'Parceria indisponível para novas contratações');
  const offerLabel: string | null = (offer as any).data?.name ?? null;

  const channel = channelFor(input.partner_link);
  const keyed = input.items.map((it, idx) => ({ ...it, key: `i${idx}` }));
  // Ofertas manuais abaixo da margem só com autorização explícita do proprietário (tratado em pricingBundle).
  const { pr, pub, sel } = pricingBundle(cfg, keyed.map((i) => ({ key: i.key, category_id: i.category_id, quantity: i.quantity, year: i.year ?? null })), channel, term,
    input.selection ?? null, meta.manual);
  const anyAvailable = pr.tiers.essencial.available || pr.tiers.premium.available;
  const custom = pr.customItemKeys.length > 0 || !anyAvailable;

  const token = newToken();
  const now = Date.now();
  const cat = new Map(cfg.categories.map((c) => [c.id, c]));
  let quote: any = null;
  for (let attempt = 0; attempt < 5 && !quote; attempt++) {
    const d = new Date();
    const code = `${tenant.code_prefix}-${String(d.getFullYear()).slice(2)}${String(d.getMonth() + 1).padStart(2, '0')}-${randomCode(5)}`;
    const r = await sb.from('quotes').insert({
      tenant_id: tenant.id, code, token_hash: sha256(token),
      link_expires_at: new Date(now + s.link_expiry_days * DAY).toISOString(),
      valid_until: new Date(now + s.proposal_validity_days * DAY).toISOString(),
      customer_type: input.customer_type, contact_name: input.contact_name, company_name: input.company_name ?? null,
      trade_name: input.trade_name ?? null, responsible_name: input.responsible_name ?? null, document: input.document ?? null,
      whatsapp: input.whatsapp, email: input.email ?? null, city: input.city,
      partner_link: input.partner_link, partner_offer_label: offerLabel, requested_channel: channel, channel, term_months: term,
      pricing: pub, plan_selection: sel, has_custom_items: pr.customItemKeys.length > 0,
      quote_status: custom ? 'custom_analysis' : 'generated',
      ref_code: input.ref ?? null, utm_source: input.utm_source ?? null, utm_medium: input.utm_medium ?? null, utm_campaign: input.utm_campaign ?? null,
      consent_at: new Date().toISOString(), consent_version: s.consent_version,
      ip_hash: meta.ip_hash ?? null, user_agent: meta.user_agent?.slice(0, 300) ?? null,
      is_manual: !!meta.manual, margin_override: !!meta.manual?.marginOverride, created_by: meta.manual?.user_id ?? null,
      assigned_to: meta.manual?.user_id ?? null, notes: meta.manual?.notes ?? null,
    }).select('id,code').single();
    if (r.error) { if (r.error.code === '23505') continue; console.error(r.error); throw new HttpError(500, 'Não foi possível registrar o orçamento'); }
    quote = r.data;
  }
  if (!quote) throw new HttpError(500, 'Não foi possível gerar o código do orçamento');

  const items = keyed.map((it, idx) => {
    const m = it.model_id ? mMap.get(it.model_id) : null;
    const b = it.brand_id ? bMap.get(it.brand_id) : null;
    const c = cat.get(it.category_id)!;
    const validModel = m && m.category_id === it.category_id ? m : null;
    return {
      tenant_id: tenant.id, quote_id: quote.id, category_id: it.category_id, category_slug: c.slug, category_name: c.name,
      brand_id: b?.id ?? null, brand_name: b?.name ?? it.brand_name ?? null, model_id: validModel?.id ?? null,
      model_name: validModel?.name ?? it.model_name ?? null, year: it.year ?? null, quantity: it.quantity,
      image_url: validModel?.image_url ?? null, is_generic_image: !validModel?.image_url,
      pricing: { key: it.key, essencial: pub.tiers.essencial.lines.find((l) => l.key === it.key) ?? null, premium: pub.tiers.premium.lines.find((l) => l.key === it.key) ?? null },
      sort: idx,
    };
  });
  // Gravações independentes em paralelo (o banco fica em outra região: cada ida e volta custa ~150 ms).
  const who = input.company_name || input.contact_name;
  const [ins, fin] = await Promise.all([
    sb.from('quote_items').insert(items),
    sb.from('quote_financials').insert({
      quote_id: quote.id, tenant_id: tenant.id, margin_ok: pr.tiers.essencial.internal.ok || pr.tiers.premium.internal.ok,
      snapshot: { result: pr, costs: cfg.costs, minMarginCents: cfg.minMarginCents, computedAt: new Date().toISOString() },
    }),
    logEvent(tenant.id, quote.id, 'created', meta.manual ? 'Proposta manual criada pela equipe' : 'Orçamento gerado pelo simulador', { ref: input.ref }, meta.manual ? 'staff' : 'client', meta.manual?.user_id),
    notify(tenant.id, custom ? 'custom_quote' : 'new_quote', custom ? 'Orçamento para análise personalizada' : 'Novo orçamento',
      `${who} — ${pr.totalVehicles} veículo(s) — ${quote.code}`, `/admin/orcamentos/${quote.id}`),
  ]);
  must(ins as any, 'Falha ao salvar veículos do orçamento');
  must(fin as any, 'Falha ao salvar análise financeira');
  return { token, code: quote.code, id: quote.id };
}

// ================== PROPOSTA (acesso individual) ==================
async function loadByToken(token: string) {
  if (!/^[A-Za-z0-9_-]{40,60}$/.test(token)) throw new HttpError(404, 'Proposta não encontrada');
  const r = await db().from('quotes').select('*').eq('token_hash', sha256(token)).maybeSingle();
  if (!r.data) throw new HttpError(404, 'Proposta não encontrada');
  if (new Date(r.data.link_expires_at) < new Date()) throw new HttpError(410, 'Este link expirou. Solicite um novo link pelo WhatsApp.');
  return r.data as any;
}

function isVerified(q: any, code: string | null) {
  return !!code && onlyDigits(code).length === 4 && onlyDigits(q.whatsapp).slice(-4) === onlyDigits(code);
}

async function requireVerify(q: any, code: string | null) {
  if (isVerified(q, code)) return;
  // Somente tentativas erradas contam: 8 a cada 15 min e 20 por dia por proposta
  await rateLimit(`verifyfail:${q.id}`, 8, 900);
  await rateLimit(`verifyfail-day:${q.id}`, 20, 86400);
  throw new HttpError(403, 'Confirme os 4 últimos dígitos do WhatsApp informado no orçamento.', 'verify');
}

async function tenantBundle(tenantId: string) {
  const sb = db();
  const [settings, tenant, benefits, campaign] = await Promise.all([
    sb.from('tenant_settings').select('*').eq('tenant_id', tenantId).single(),
    sb.from('tenants').select('name,legal_name,document,slug').eq('id', tenantId).single(),
    sb.from('benefits').select('scope,title,description,conditional,condition_note,icon,sort').eq('tenant_id', tenantId).eq('active', true).order('sort'),
    sb.from('campaigns').select('name,headline,description,starts_at,ends_at').eq('tenant_id', tenantId).eq('active', true).limit(5),
  ]);
  const now = new Date();
  const camp = (campaign.data ?? []).find((c: any) => (!c.starts_at || new Date(c.starts_at) <= now) && (!c.ends_at || new Date(c.ends_at) >= now)) ?? null;
  return { settings: settings.data as any, tenant: tenant.data as any, benefits: benefits.data ?? [], campaign: camp };
}

const num = (c: number) => fmtBRL(c).replace(/^R\$\s?/, '').trim();
const PLAN = (t: string) => (t === 'premium' ? 'Premium' : t === 'mixed' ? 'Personalizado por veículo' : 'Essencial');
/** Seleção enviada pelo navegador: somente chaves de item (i0, i1…) e quantidades inteiras; limites aplicados no cálculo. */
function parseSelection(raw: any): Selection {
  const out: Selection = {};
  for (const [k, v] of Object.entries(raw ?? {}).slice(0, 200)) if (/^i\d{1,3}$/.test(k)) out[k] = Math.max(0, Math.min(100000, Math.trunc(Number(v) || 0)));
  return out;
}

/** Metadados do sistema anterior ({nome}, {bens}…), para reaproveitar o contrato oficial sem reescrevê-lo. */
export interface ContractMeta { code: string; version: number; name: string }
export const newValidationCode = () => `${randomCode(4)}-${randomCode(4)}-${randomCode(4)}`;
function legacyVars(q: any, tr: any, customer: any, vehicles: any[], addr: string, meta?: ContractMeta) {
  const pj = customer?.person_type === 'pj';
  const phone = fmtPhone(customer?.phone);
  const lineMonthly = new Map<string, number>((tr.lines ?? []).map((l: any) => [`${l.category_name}|${l.appliedTier}`, l.unitMonthly]));
  const vMonthly = (v: any) => v.monthly_cents ?? lineMonthly.get(`${v.category_name}|${v.tier ?? q.selected_tier}`);
  const bens = vehicles.length ? [`Total de Rastreadores Instalados: ${vehicles.length} unidade(s).`, '',
    ...vehicles.map((v) => `Placa: ${v.plate ?? 'a cadastrar'}   Marca: ${v.brand_name ?? '—'}   Modelo: ${[v.model_name, v.year].filter(Boolean).join(' ') || '—'}   Plano: ${PLAN(v.tier ?? q.selected_tier)}${vMonthly(v) != null ? ` (R$ ${num(vMonthly(v)!)}/mês)` : ''}`)].join('\n') : '';
  const dd = Number(q.contract_data?.due_day);
  // Boleto: dia escolhido pelo cliente. Cartão e PIX: definido automaticamente (dia da ativação de cada veículo ou dia fixo configurado).
  const autoDue = !!q.payment_method && q.payment_method !== 'boleto';
  const due = q.payment_method === 'cartao' ? `Parcelas mensais na fatura do cartão de crédito (${Math.max(1, Number(q.term_months) - 1)} parcelas; data da 1ª parcela conforme o emissor do cartão)`
    : dd >= 1 && dd <= 31 ? `Todo dia ${dd}${dd > 28 ? ' (nos meses sem esse dia, no último dia do mês)' : ''}` : autoDue ? 'Mensal, no mesmo dia da ativação de cada veículo (nos meses sem esse dia, no último dia do mês)' : '';
  const prem = vehicles.filter((v) => (v.tier ?? q.selected_tier) === 'premium');
  const premLabel = (v: any) => v.plate ?? ([v.brand_name, v.model_name].filter(Boolean).join(' ') || v.category_name || 'veículo');
  const guincho = !vehicles.length ? '' : prem.length
    ? `Guincho até 100 km (plano Premium) para ${prem.length} veículo(s): ${prem.map(premLabel).join(', ')}. Demais veículos: plano Essencial, sem guincho. Condições conforme o regulamento da assistência.`
    : 'Não contratada (todos os veículos no plano Essencial).';
  return {
    nome: customer?.name ?? '', nomeUpper: (customer?.name ?? '').toUpperCase(),
    pessoa: customer ? (pj ? 'Jurídica' : 'Física') : '', tipoPessoa: customer ? (pj ? 'CNPJ' : 'CPF') : '',
    documento: fmtDoc(customer?.document), endereco: addr, enderecoUpper: addr.toUpperCase(),
    cidade: customer?.address_city ?? '', uf: customer?.address_state ?? '',
    telefone: phone, celular: phone, email: customer?.email ?? '',
    valorAdesao: num(tr.adhesion), valorMensalidade: num(tr.monthly), valorTotalMensalidade: num(tr.monthly),
    dataVencimento: due, bens, prazoMeses: String(q.term_months), prazoContrato: String(q.term_months), plano: PLAN(q.selected_tier),
    numeroContrato: q.code, valorTotalContrato: num(tr.contractTotal), valorTotalDesconto: num(Math.max(0, tr.contractSavings ?? 0)),
    primeiroVencimento: due ? `individual por veículo: a 1ª mensalidade é gratuita e o primeiro vencimento cobrado ocorre no dia ${dd ? 'definido' : 'da ativação'} após o primeiro mês de serviço contado da ativação de cada veículo` : '',
    condicoesGuincho: guincho,
    assinaturaEletronica: 'Aceite eletrônico pelo link individual da proposta, com identificação do CONTRATANTE (nome e CPF/CNPJ conferidos com o cadastro e código enviado ao WhatsApp cadastrado), declaração expressa de concordância, data e horário do servidor, endereço IP protegido por hash, dispositivo e impressão digital SHA-256 deste documento. O certificado de aceite acompanha a cópia do contrato.',
    versaoContrato: meta ? `v${meta.version} — ${meta.name}` : '', codigoValidacao: meta?.code ?? '',
    dataExtenso: new Date().toLocaleDateString('pt-BR', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'America/Bahia' }),
  };
}

/** Forma de pagamento e condições de cobrança (campos disponíveis para o modelo contratual). */
function payVars(q: any) {
  const m: PayMethod | null = isPayMethod(q.payment_method) ? q.payment_method : null;
  const dd = Number(q.contract_data?.due_day) || null;
  const ad: PayMethod | null = isPayMethod(q.adhesion_method) ? q.adhesion_method : null;
  const forma = m ? `Adesão: ${ADHESION_LABEL[ad ?? m]}. Mensalidades: ${PAY_LABEL[m]}` : ''; const cond = m ? paymentTermsText(m, m === 'cartao' ? null : dd, q.term_months, ad ?? m) : '';
  const n = Math.max(1, Number(q.term_months) - 1); const mt = Number(q.monthly_total_cents ?? 0);
  const parc = m === 'cartao' && mt > 0 ? `${n}x de R$ ${num(mt)} — valor total autorizado no cartão R$ ${num(mt * n)} (limite comprometido; sem a adesão e sem a 1ª mensalidade grátis)` : '';
  return { 'pagamento.forma': forma, 'pagamento.condicoes': cond, formaPagamento: forma, condicoesPagamento: cond, 'pagamento.parcelamento': parc, parcelamentoCartao: parc };
}

export function contractVars(q: any, bundle: any, customer: any, vehicles: any[], meta?: ContractMeta) {
  const t = q.selected_tier as PlanKey;
  const tr = q.pricing.tiers[t] ?? q.pricing.tiers.mixed;
  const hasPremium = t === 'premium' || (t === 'mixed' && (tr.lines ?? []).some((l: any) => l.appliedTier === 'premium'));
  const addr = customer ? [`${customer.address_street ?? ''}, ${customer.address_number ?? ''}`, customer.address_complement, customer.address_district,
    `${customer.address_city ?? ''}/${customer.address_state ?? ''}`, customer.address_zip ? `CEP ${customer.address_zip}` : null].filter(Boolean).join(' — ') : '';
  const benefits = bundle.benefits.filter((b: any) => b.scope === 'essencial' || b.scope === 'general' || b.scope === 'campaign' || (hasPremium && b.scope === 'premium'))
    .map((b: any) => `• ${b.title}${b.conditional && b.condition_note ? ` (${b.condition_note})` : ''}${t === 'mixed' && b.scope === 'premium' ? ' — somente nos veículos do plano Premium' : ''}`).join('\n');
  const s = bundle.settings;
  return {
    'empresa.nome': bundle.tenant.legal_name || bundle.tenant.name, 'empresa.documento': bundle.tenant.document ? fmtDoc(bundle.tenant.document) : '',
    'empresa.endereco': [s.address, s.city && `${s.city}/${s.state ?? ''}`].filter(Boolean).join(' — '),
    'contratante.nome': customer?.name ?? '', 'contratante.fantasia': customer?.trade_name ?? '', 'contratante.documento': fmtDoc(customer?.document),
    'contratante.responsavel': customer?.responsible_name ?? customer?.name ?? '', 'contratante.responsavel_documento': fmtDoc(customer?.responsible_document ?? customer?.document),
    'contratante.endereco': addr, 'contratante.telefone': fmtPhone(customer?.phone), 'contratante.email': customer?.email ?? '',
    'plano.nome': PLAN(t), 'plano.prazo': String(q.term_months),
    'plano.adesao': fmtBRL(tr.adhesion), 'plano.mensalidade': fmtBRL(tr.monthly), 'plano.total_contrato': fmtBRL(tr.contractTotal),
    'veiculos.lista': vehicles.map((v, i) => `${i + 1}. ${[v.brand_name, v.model_name].filter(Boolean).join(' ') || v.category_name || 'Veículo'} ${v.year ?? ''} — Placa ${v.plate ?? 'a cadastrar'} — Cor ${v.color ?? '—'}${v.chassis ? ` — Chassi ${v.chassis}` : ''}${v.renavam ? ` — RENAVAM ${v.renavam}` : ''} — Plano ${PLAN(v.tier ?? t)}${v.monthly_cents != null ? ` (${fmtBRL(v.monthly_cents)}/mês)` : ''}`).join('\n'),
    'veiculos.quantidade': String(vehicles.length), beneficios: benefits, 'proposta.codigo': q.code,
    data: new Date().toLocaleDateString('pt-BR', { timeZone: 'America/Bahia' }),
    ...payVars(q),
    ...legacyVars(q, tr, customer, vehicles, addr, meta),
  };
}

async function tryPrepareContract(q: any) {
  const sb = db();
  const tpl = await sb.from('contract_templates').select('*').eq('tenant_id', q.tenant_id).eq('status', 'approved').order('approved_at', { ascending: false }).limit(1).maybeSingle();
  if (!tpl.data) return false;
  const bundle = await tenantBundle(q.tenant_id);
  const customer = q.customer_id ? (await sb.from('customers').select('*').eq('id', q.customer_id).single()).data : null;
  const vehicles = must(await sb.from('vehicles').select('*').eq('quote_id', q.id).order('created_at')) as any[];
  const existing = await sb.from('contracts').select('id,status,validation_code').eq('quote_id', q.id).maybeSingle();
  if (existing.data?.status === 'accepted') return true;
  const code = existing.data?.validation_code ?? newValidationCode();
  const vars = contractVars(q, bundle, customer, vehicles, { code, version: tpl.data.version, name: tpl.data.name }) as Record<string, string>;
  const rendered = renderContract(tpl.data.body, vars); const missing = rendered.missing; let text = rendered.text;
  // O modelo sem campo de forma de pagamento recebe um anexo com os dados registrados na contratação (não é cláusula nova).
  if (vars.formaPagamento && !/pagamento\.forma|formaPagamento|pagamento\.condicoes|condicoesPagamento/.test(tpl.data.body))
    text += `\n\nANEXO — FORMA DE PAGAMENTO ESCOLHIDA (registro dos dados informados na contratação)\nForma de pagamento: ${vars.formaPagamento}\nAdesão: R$ ${vars.valorAdesao}\nMensalidade total: R$ ${vars.valorTotalMensalidade}${vars.parcelamentoCartao ? `\nParcelamento no cartão: ${vars.parcelamentoCartao}` : ''}\nVencimento das mensalidades: ${vars.dataVencimento}\nCondições: ${vars.condicoesPagamento}`;
  const gaps = missing.filter((k) => REQUIRED_FIELDS.includes(k));
  if (gaps.length) { // nunca gera contrato com dado essencial ausente
    const msg = `${q.code}: ${gaps.join(', ')}`;
    const seen = await sb.from('notifications').select('id').eq('tenant_id', q.tenant_id).eq('body', msg).limit(1);
    if (!seen.data?.length) await notify(q.tenant_id, 'contract_template', 'Contrato não gerado: dados ausentes', msg, `/admin/orcamentos/${q.id}`);
    return false;
  }
  const row = { tenant_id: q.tenant_id, quote_id: q.id, customer_id: q.customer_id, template_id: tpl.data.id, template_version: tpl.data.version,
    rendered_body: text, body_sha256: sha256(text), status: 'awaiting_acceptance', validation_code: code };
  if (existing.data) must(await sb.from('contracts').update(row).eq('id', existing.data.id));
  else must(await sb.from('contracts').insert(row));
  must(await sb.from('quotes').update({ contract_status: 'awaiting_acceptance' }).eq('id', q.id));
  q.contract_status = 'awaiting_acceptance';
  return true;
}

/** Formas de pagamento: adesão (independente) e mensalidades, com o preço final de cada uma e, no cartão, o parcelado (parcelas, total e limite). */
async function paymentInfo(q: any, items: any[]) {
  const sb = db();
  const [cfg, sub, plans] = await Promise.all([loadPricingConfig(q.tenant_id), sb.from('payment_subscriptions').select('status,card_brand,card_last4,card_exp_month,card_exp_year,failed_count').eq('quote_id', q.id).maybeSingle(),
    sb.from('card_installment_plans').select('status,installments,installment_cents,total_cents,first_installment_days,card_brand,card_last4,authorized_at,reason,refunded_cents,provider,simulated').eq('quote_id', q.id).order('created_at', { ascending: false }).limit(5)]);
  const ps = await paymentSettings(q.tenant_id);
  const tier = (q.selected_tier ?? 'mixed') as PlanKey;
  const keyed = items.map((i: any, idx: number) => ({ key: `i${idx}`, category_id: i.category_id, quantity: i.quantity, year: i.year ?? null }));
  let online = false; let caps: any = null; try { caps = (await gatewayFor(q.tenant_id)).capabilities; online = true; } catch { /* bloqueado */ }
  const choosing = q.contract_status === 'data_pending' || (q.payment_method === 'cartao' && q.payment_status === 'approved' && q.installation_status === 'not_released');
  const options = !choosing ? [] : await Promise.all(enabledMethods(ps).map(async (m) => {
    const t = q.is_manual ? q.pricing.tiers[tier] ?? q.pricing.tiers.mixed
      : (pricingBundle(cfg, keyed, q.channel, q.term_months, q.plan_selection ?? null, undefined, m).pub.tiers as any)[tier];
    const plan = m === 'cartao' && t?.monthly != null ? await cardPlanFor(q, t.monthly) : null;
    return { method: m, label: PAY_LABEL[m], preferred: m === ps.preferred, monthly: t?.monthly ?? null, adhesion: t?.adhesion ?? null, plan };
  }));
  const active = (plans.data ?? []).find((p: any) => ['authorized', 'partially_refunded', 'refunded'].includes(p.status)) ?? null;
  const lastTry = (plans.data ?? [])[0] ?? null;
  const planNow = q.payment_method === 'cartao' && q.contract_status === 'accepted' ? await cardPlanFor(q) : null;
  return { selected: q.payment_method ?? null, adhesion_method: q.adhesion_method ?? q.payment_method ?? null,
    adhesion_options: q.contract_status !== 'data_pending' ? [] : enabledMethods(ps).map((m) => ({ method: m, label: ADHESION_LABEL[m] })),
    options, online, retry: ps.retry,
    provider: caps ? { name: caps.provider, confirmed: caps.confirmed, note: caps.note, first_installment_days: caps.first_installment_days } : null,
    card_plan: active ? { ...active } : null, card_plan_last: lastTry && !active ? { status: lastTry.status, reason: lastTry.reason, last4: lastTry.card_last4 } : null,
    card_plan_offer: planNow,
    needs_card_plan: q.payment_method === 'cartao' && q.payment_status === 'approved' && !active,
    can_switch_pix: false, can_switch_card: false,
    card: sub.data ? { status: sub.data.status, brand: sub.data.card_brand, last4: sub.data.card_last4, exp: `${String(sub.data.card_exp_month).padStart(2, '0')}/${String(sub.data.card_exp_year).slice(-2)}`, failed: sub.data.failed_count } : null };
}

export async function getProposal(token: string, verifyCode: string | null) {
  const sb = db();
  const q = await loadByToken(token);
  if (q.contract_status === 'awaiting_template') await tryPrepareContract(q);
  const [items, bundle, pv] = await Promise.all([
    sb.from('quote_items').select('id,category_id,category_slug,category_name,brand_name,model_name,year,quantity,image_url,is_generic_image,pricing,sort').eq('quote_id', q.id).order('sort'),
    tenantBundle(q.tenant_id),
    sb.from('partner_validations').select('status,due_at,decided_at').eq('quote_id', q.id).order('created_at', { ascending: false }).limit(1).maybeSingle(),
  ]);
  const cats = await sb.from('vehicle_categories').select('id,kind,generic_image_url').eq('tenant_id', q.tenant_id);
  const catMap = new Map((cats.data ?? []).map((c: any) => [c.id, c]));
  const s = bundle.settings;
  const verified = isVerified(q, verifyCode);
  if (verifyCode && !verified) { await rateLimit(`verifyfail:${q.id}`, 8, 900); await rateLimit(`verifyfail-day:${q.id}`, 20, 86400); }
  const stage = stageOf(q);

  let sensitive: any = null;
  if (verified) {
    const [contract, payments, installation, vehicles] = await Promise.all([
      sb.from('contracts').select('rendered_body,body_sha256,status,accepted_at,template_version,validation_code,evidence_sha256,accepted_name,accepted_document').eq('quote_id', q.id).maybeSingle(),
      sb.from('payments').select('id,kind,installment,amount_cents,due_date,status,txid,rejection_reason,method,boleto_line,pix_payload,approved_at,provider_ref,attempts,last_attempt_status,last_attempt_reason,next_retry_at,vehicle_id,dunning_stage').eq('quote_id', q.id).order('installment'),
      sb.from('installations').select('status,scheduled_date,scheduled_time,address').eq('quote_id', q.id).maybeSingle(),
      sb.from('vehicles').select('id,quote_item_id,category_name,brand_name,model_name,year,plate,plate_missing_reason,color,chassis,renavam,engine,nickname,status,doc_paths').eq('quote_id', q.id).order('created_at'),
    ]);
    const customer = q.customer_id ? (await sb.from('customers').select('person_type,name,trade_name,document,responsible_name,responsible_document,email,phone,address_zip,address_street,address_number,address_complement,address_district,address_city,address_state').eq('id', q.customer_id).single()).data : null;
    sensitive = {
      payment: await paymentInfo(q, items.data ?? []),
      customer, contract: contract.data, payments: payments.data ?? [], installation: installation.data, vehicles: vehicles.data ?? [], due_day: q.contract_data?.due_day ?? null, quote_phone: onlyDigits(q.whatsapp),
      pix: s.pix_key ? { key: s.pix_key, key_type: s.pix_key_type, beneficiary: s.pix_beneficiary, city: s.pix_city, instructions: s.pix_instructions } : null,
    };
  }

  return {
    quote: {
      code: q.code, created_at: q.created_at, valid_until: q.valid_until, customer_type: q.customer_type, contact_name: q.contact_name,
      company_name: q.company_name, trade_name: q.trade_name, responsible_name: q.responsible_name, city: q.city,
      partner_link: q.partner_link, partner_offer_label: q.partner_offer_label, channel: q.channel, requested_channel: q.requested_channel,
      term_months: q.term_months, selected_tier: q.selected_tier, has_custom_items: q.has_custom_items, is_special: !!q.is_manual,
      quote_status: q.quote_status, partner_status: q.partner_status, contract_status: q.contract_status, payment_status: q.payment_status,
      installation_status: q.installation_status, client_status: q.client_status, stage,
      whatsapp_hint: `••••${onlyDigits(q.whatsapp).slice(-4).replace(/\d/g, '•')}`.slice(0, 8),
    },
    items: (items.data ?? []).map((i: any) => ({ ...i, kind: (catMap.get(i.category_id) as any)?.kind ?? 'car',
      // Foto do modelo (catálogo) tem prioridade; sem ela, imagem da categoria ou silhueta ilustrativa.
      image_url: (!i.is_generic_image && i.image_url) || (catMap.get(i.category_id) as any)?.generic_image_url || null })),
    pricing: q.pricing,
    benefits: bundle.benefits, campaign: bundle.campaign,
    partnerValidation: pv.data ? { status: pv.data.status, due_at: pv.data.due_at } : null,
    // Empresa de demonstração (banco ou lista do servidor) nunca é tratada como contratação real: documentos saem marcados.
    contracting: (await tenantIsDemo(q.tenant_id)) ? 'demo' : contractingBlocked() ? ((await isDemoTenant(q.tenant_id)) ? 'demo' : 'blocked') : 'real',
    company: { tow_image_url: s.tow_image_url ?? null, tow_image_credit: s.tow_image_credit ?? null, name: s.brand_name, legal_name: bundle.tenant.legal_name, document: bundle.tenant.document, slogan: s.slogan, whatsapp: s.whatsapp,
      email: s.email, phone: s.phone, city: s.city, state: s.state, logo_url: s.logo_url, logo_light_url: s.logo_light_url,
      website: s.website, instagram: s.instagram, about: s.about_text, partner_validation_hours: s.partner_validation_hours, allowed_terms: s.allowed_terms },
    verified, sensitive,
  };
}

async function reprice(q: any, opts: { term?: number; channel?: string; selection?: Selection | null; payMethod?: PayMethod }, event?: (changed: boolean, sel: Selection) => [string, string, unknown] | null) {
  const sb = db();
  const [cfg, itemsR] = await Promise.all([loadPricingConfig(q.tenant_id), sb.from('quote_items').select('id,category_id,quantity,year,sort').eq('quote_id', q.id).order('sort')]);
  const items = must(itemsR) as any[];
  const term = opts.term ?? q.term_months;
  if (!cfg.allowedTerms.includes(term)) throw new HttpError(422, 'Prazo indisponível');
  const channel = (opts.channel ?? q.channel) as any;
  const keyed = items.map((i, idx) => ({ id: i.id, key: `i${idx}`, category_id: i.category_id, quantity: i.quantity, year: i.year ?? null }));
  const selection = opts.selection !== undefined ? opts.selection : (q.plan_selection ?? q.pricing?.selection ?? null);
  const payMethod = opts.payMethod ?? q.payment_method ?? null;
  const { pr, pub, sel } = pricingBundle(cfg, keyed, channel, term, selection, undefined, payMethod);
  const plan = q.selected_tier as PlanKey | null;
  const tierOk = (k: PlanKey) => !!(pr.tiers as any)[k]?.available;
  const changed = term !== q.term_months || channel !== q.channel || JSON.stringify(sel) !== JSON.stringify(q.plan_selection ?? {});
  const now = new Date().toISOString();
  await Promise.all([
    sb.from('quotes').update({
      ...(opts.payMethod ? { payment_method: opts.payMethod } : {}),
      pricing: pub, plan_selection: sel, term_months: term, channel, valid_until: new Date(Date.now() + cfg.settings.proposal_validity_days * DAY).toISOString(),
      quote_status: pr.customItemKeys.length || !(pr.tiers.essencial.available || pr.tiers.premium.available) ? 'custom_analysis' : q.quote_status === 'expired' ? 'generated' : q.quote_status,
      ...(plan ? totalsFor(pr, tierOk(plan) ? plan : null) : {}),
      ...(plan && !tierOk(plan) ? { selected_tier: null } : {}),
      // Aprovações valem para a condição aprovada: mudou prazo/planos, volta para conferência.
      ...(changed && !q.is_manual ? { margin_override: false, fleet_approved_at: null, fleet_approved_by: null } : {}),
    }).eq('id', q.id).then(must),
    ...keyed.map((k) => sb.from('quote_items').update({ pricing: { key: k.key, essencial: pub.tiers.essencial.lines.find((l) => l.key === k.key) ?? null,
      premium: pub.tiers.premium.lines.find((l) => l.key === k.key) ?? null, premium_units: sel[k.key] ?? 0 } }).eq('id', k.id).then(must)),
    sb.from('quote_financials').upsert({ quote_id: q.id, tenant_id: q.tenant_id, margin_ok: pr.tiers.essencial.internal.ok || pr.tiers.premium.internal.ok,
      snapshot: { result: pr, costs: cfg.costs, minMarginCents: cfg.minMarginCents, computedAt: now }, computed_at: now }).then(must),
    // Histórico gravado junto (sem ida extra ao banco).
    ...(() => { const e = event?.(changed, sel); return e ? [logEvent(q.tenant_id, q.id, e[0], e[1], e[2])] : []; })(),
  ]);
  Object.assign(q, { pricing: pub, plan_selection: sel, term_months: term, channel, ...(opts.payMethod ? { payment_method: opts.payMethod } : {}) });
  return pr;
}

const PROOF_MIME: Record<string, string> = { 'application/pdf': 'pdf', 'image/jpeg': 'jpg', 'image/png': 'png' };
function sniffMime(buf: Buffer): string | null {
  if (buf.subarray(0, 4).toString() === '%PDF') return 'application/pdf';
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'image/jpeg';
  if (buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png';
  if (buf.subarray(0, 4).toString() === 'RIFF' && buf.subarray(8, 12).toString() === 'WEBP') return 'image/webp';
  return null;
}
const DOC_MIME: Record<string, string> = { ...PROOF_MIME, 'image/webp': 'webp' };
const VEHICLE_DOCS = ['foto', 'crlv', 'licenciamento', 'seguro', 'comprovante'] as const;
const MAX_DOC = 10 * 1024 * 1024;
const YEAR_MAX = () => new Date().getFullYear() + 1;
/** Ficha do veículo enviada pelo cliente (após a aprovação do pagamento). */
function vehicleFields(v: any) {
  const errs: string[] = [];
  const plateRaw = str(v.plate, 10); const reason = optStr(v.plate_missing_reason, 160);
  let plate: string | null = null;
  if (plateRaw) { if (!isPlate(plateRaw)) errs.push(`Placa inválida: ${plateRaw}`); else plate = normalizePlate(plateRaw); }
  else if (!reason || reason.length < 5) errs.push('Informe a placa ou justifique a ausência (ex.: veículo 0 km)');
  const year = Number(v.year); if (!(year >= 1950 && year <= YEAR_MAX())) errs.push('Ano do veículo inválido');
  const brand = str(v.brand_name, 60), model = str(v.model_name, 80), color = str(v.color, 30);
  if (brand.length < 2 || model.length < 1) errs.push('Informe marca e modelo');
  if (!color) errs.push('Cor do veículo obrigatória');
  const chassis = optStr(v.chassis, 30)?.toUpperCase().replace(/\s/g, '') ?? null;
  if (chassis && !/^[A-HJ-NPR-Z0-9]{17}$/.test(chassis)) errs.push('Chassi inválido (17 caracteres)');
  if (!plate && !chassis) errs.push('Sem placa, informe o chassi');
  return { errs, row: { plate, plate_missing_reason: plate ? null : reason, year, brand_name: brand, model_name: model, color, chassis,
    renavam: optStr(v.renavam, 20), engine: optStr(v.engine, 40), nickname: optStr(v.nickname, 40) } };
}

const BLOCKED_ACTIONS = new Set(['request_contract', 'accept_conventional', 'submit_contract_data', 'accept_contract', 'proof_upload_url', 'proof_confirm', 'card_authorize', 'card_update', 'card_plan_authorize', 'boleto_issue', 'pix_issue', 'method_change', 'card_cancel',
  'submit_vehicle', 'vehicle_doc_upload_url', 'vehicle_doc_confirm']);
/** Bloqueado salvo se BLOCK_CONTRACTING=false for definido explicitamente. */
export const contractingBlocked = () => (process.env.BLOCK_CONTRACTING ?? 'true') !== 'false';

/** Empresas de demonstração isoladas (DEMO_TENANTS): a contratação simulada funciona nelas; a empresa real continua bloqueada. */
const slugCache = new Map<string, string>();
export async function isDemoTenant(tenantId: string) {
  const slugs = (process.env.DEMO_TENANTS ?? '').split(',').map((x) => x.trim()).filter(Boolean);
  if (!slugs.length || slugs.includes('rastrek-oeste')) return false; // a empresa real nunca vira demonstração
  if (!slugCache.has(tenantId)) {
    const t = await db().from('tenants').select('slug').eq('id', tenantId).maybeSingle();
    slugCache.set(tenantId, (t.data as any)?.slug ?? '');
  }
  return slugs.includes(slugCache.get(tenantId)!);
}

export async function proposalAction(token: string, body: any, meta: { ip_hash: string; user_agent: string }) {
  const [q] = await Promise.all([loadByToken(token), rateLimit(`act:${meta.ip_hash}`, 60, 600)]);
  return runAction(q, body, meta, false);
}

/** Ações executadas pela equipe no fluxo guiado "Novo cliente" (sem o código do WhatsApp; aceite do contrato continua sendo do cliente). */
export const STAFF_ACTIONS = new Set(['set_plan', 'request_contract', 'submit_contract_data', 'method_change', 'card_cancel']);
export async function staffAction(tenantId: string, quoteId: string, body: any, meta: { ip_hash: string; user_agent: string }) {
  const q = (await db().from('quotes').select('*').eq('id', quoteId).eq('tenant_id', tenantId).maybeSingle()).data as any;
  if (!q) throw new HttpError(404, 'Orçamento não encontrado');
  if (!STAFF_ACTIONS.has(str(body.action, 40))) throw new HttpError(400, 'Ação não permitida para a equipe');
  return runAction(q, body, meta, true);
}

async function runAction(q: any, body: any, meta: { ip_hash: string; user_agent: string }, staff: boolean) {
  const sb = db();
  const action = str(body.action, 40);
  const verify = staff ? onlyDigits(q.whatsapp).slice(-4) : str(body.verify, 10) || null;
  const stage = stageOf(q);
  const tenantId = q.tenant_id;
  // Modo demonstração: contratação e pagamentos bloqueados no servidor (não depende do navegador).
  if (contractingBlocked() && BLOCKED_ACTIONS.has(action) && !(await isDemoTenant(tenantId))) throw new HttpError(403, 'Contratação e pagamentos estão bloqueados nesta versão de demonstração.');

  switch (action) {
    case 'verify': {
      await requireVerify(q, verify);
      await logEvent(tenantId, q.id, 'verified', 'Identidade confirmada no link da proposta');
      return { ok: true };
    }
    case 'change_term':
    case 'set_plan':
    case 'renew': {
      if (q.contract_status !== 'not_started' || q.partner_status === 'pending') throw new HttpError(409, 'A proposta já está em contratação');
      const term = action === 'renew' ? q.term_months : Number(body.term ?? q.term_months);
      const selection = action === 'set_plan' && body.selection && typeof body.selection === 'object' ? parseSelection(body.selection) : undefined;
      if (!staff && q.is_manual && (term !== q.term_months || selection !== undefined)) throw new HttpError(409, 'Proposta com condição especial: fale com a nossa equipe para alterar prazo ou planos.');
      const beforeTerm = q.term_months;
      const pr = await reprice(q, { term, selection }, (changed, sel) => (action === 'renew' || changed
        ? [action, action === 'renew' ? 'Cliente renovou a proposta' : beforeTerm !== term ? `Cliente alterou o prazo para ${term} meses` : 'Cliente ajustou os planos por veículo', { term, selection: sel }] : null));
      return { ok: true, pricing: q.pricing, term: q.term_months, plan: selectionPlan(pr.tiers.essencial, pr.tiers.premium, q.plan_selection) };
    }
    case 'request_contract': {
      if (stage === 'expired') throw new HttpError(409, 'Proposta expirada. Atualize a proposta para continuar.');
      if (q.has_custom_items || q.quote_status === 'custom_analysis') throw new HttpError(409, 'Esta proposta requer análise personalizada da equipe');
      if (q.contract_status !== 'not_started' || q.partner_status === 'pending') throw new HttpError(409, 'Contratação já solicitada');
      // Seleção por veículo (ou plano único, compatível com versões anteriores). Recalcula com preços vigentes antes de contratar.
      let selection: Selection | null = body.selection && typeof body.selection === 'object' ? parseSelection(body.selection) : null;
      if (!selection && body.tier) {
        if (!['essencial', 'premium'].includes(body.tier)) throw new HttpError(422, 'Plano inválido');
        selection = Object.fromEntries((q.pricing.tiers.premium?.lines ?? []).map((l: any) => [l.key, body.tier === 'premium' && l.appliedTier === 'premium' ? l.quantity : 0]));
      }
      if (!selection) selection = q.plan_selection ?? {};
      const reqTerm = Number(body.term ?? q.term_months);
      if (q.is_manual && (reqTerm !== q.term_months || JSON.stringify(normalizeSelection(q.pricing.tiers.essencial, q.pricing.tiers.premium, selection)) !== JSON.stringify(q.plan_selection ?? normalizeSelection(q.pricing.tiers.essencial, q.pricing.tiers.premium, {}))))
        throw new HttpError(409, 'Proposta com condição especial: fale com a nossa equipe para alterar prazo ou planos.');
      if (!q.is_manual) await reprice(q, { term: reqTerm, selection });
      const tier = selectionPlan(q.pricing.tiers.essencial, q.pricing.tiers.premium, q.plan_selection ?? {}) as PlanKey;
      const t = q.pricing.tiers[tier] ?? q.pricing.tiers.mixed;
      if (!t?.available) throw new HttpError(409, 'Plano indisponível para esta proposta');
      // Proteção financeira no servidor: margem entre a mínima e a saudável exige aprovação administrativa.
      if (!q.margin_override) {
        const fin = (await sb.from('quote_financials').select('snapshot').eq('quote_id', q.id).maybeSingle()).data as any;
        const st = fin?.snapshot?.result?.tiers?.[tier]?.internal?.status;
        if (st === 'blocked') throw new HttpError(409, 'Plano indisponível para esta proposta');
        if (st === 'approval') {
          await logEvent(tenantId, q.id, 'approval_required', `Plano ${tier} requer aprovação administrativa (margem abaixo da faixa saudável)`);
          await notify(tenantId, 'approval_required', 'Aprovação de margem pendente', `${q.company_name || q.contact_name} — ${q.code}`, `/admin/orcamentos/${q.id}`);
          throw new HttpError(409, 'Esta condição passa por aprovação da nossa equipe. Entraremos em contato em breve.');
        }
      }
      // Frota grande: aprovação comercial (margem e estoque conferidos) antes de seguir para contrato e pagamento.
      const st0 = (await sb.from('tenant_settings').select('large_fleet_threshold').eq('tenant_id', tenantId).single()).data as any;
      const qty = (q.pricing?.totalVehicles ?? 0) as number;
      if (qty >= (st0?.large_fleet_threshold ?? 10) && !q.fleet_approved_at) {
        await logEvent(tenantId, q.id, 'fleet_approval_required', `Frota de ${qty} veículos aguarda aprovação comercial (plano ${tier})`);
        await notify(tenantId, 'fleet_approval', 'Aprovação de frota pendente', `${q.company_name || q.contact_name} — ${q.code} (${qty} veículos)`, `/admin/orcamentos/${q.id}`);
        throw new HttpError(409, 'Propostas de frota passam por aprovação comercial e conferência de equipamentos. Nossa equipe entrará em contato em breve.');
      }
      const totals = { selected_tier: tier, adhesion_total_cents: t.adhesion, monthly_total_cents: t.monthly, contract_total_cents: t.contractTotal };
      if (tier === 'mixed') (totals as any).pricing = q.pricing; // mantém a composição gravada
      if (needsPartnerValidation(q.channel) && q.partner_status !== 'approved') {
        const s = (await sb.from('tenant_settings').select('partner_validation_hours').eq('tenant_id', tenantId).single()).data as any;
        const due = new Date(Date.now() + s.partner_validation_hours * 3600000).toISOString();
        const slugs = q.channel === 'combo' ? ['xgs', 'marte'] : [q.channel];
        must(await sb.from('partner_validations').insert(slugs.map((p: string) => ({ tenant_id: tenantId, quote_id: q.id, partner_slug: p, offer_label: p === 'xgs' ? q.partner_offer_label : null, due_at: due }))));
        must(await sb.from('quotes').update({ ...totals, partner_status: 'pending', pipeline_stage: 'contratacao', quote_status: 'negotiating' }).eq('id', q.id));
        await logEvent(tenantId, q.id, 'contract_requested', `Cliente escolheu o plano ${PLAN(tier)} e aguarda validação do parceiro`);
        await notify(tenantId, 'partner_validation', 'Validação de parceiro pendente', `${q.company_name || q.contact_name} — ${q.code} (${slugs.join(' + ').toUpperCase()})`, '/admin/validacoes');
        return { ok: true, pending: true };
      }
      must(await sb.from('quotes').update({ ...totals, contract_status: 'data_pending', pipeline_stage: 'contratacao', quote_status: 'negotiating' }).eq('id', q.id));
      await logEvent(tenantId, q.id, 'contract_requested', `Cliente escolheu o plano ${PLAN(tier)}`, { selection: q.plan_selection, term: q.term_months });
      await notify(tenantId, 'contract_requested', 'Cliente quer contratar', `${q.company_name || q.contact_name} — ${q.code}`, `/admin/orcamentos/${q.id}`);
      return { ok: true };
    }
    case 'accept_conventional': {
      if (q.partner_status !== 'rejected') throw new HttpError(409, 'Ação indisponível');
      if (body.accept !== true) throw new HttpError(422, 'É necessário aceitar os novos valores');
      const pr = await reprice({ ...q, selected_tier: q.selected_tier }, { channel: 'conventional' });
      const tier = (q.selected_tier && pr.tiers[q.selected_tier as Tier].available ? q.selected_tier : 'essencial') as Tier;
      if (!pr.tiers[tier].available) throw new HttpError(409, 'Plano indisponível — nossa equipe entrará em contato');
      must(await sb.from('quotes').update({ selected_tier: tier, ...totalsFor(pr, tier), contract_status: 'data_pending' }).eq('id', q.id));
      await logEvent(tenantId, q.id, 'accepted_conventional', 'Cliente aceitou os valores convencionais', { tier, monthly: pr.tiers[tier].monthly });
      return { ok: true };
    }
    case 'submit_contract_data': {
      await requireVerify(q, verify);
      if (!['data_pending', 'awaiting_template', 'awaiting_acceptance'].includes(q.contract_status)) throw new HttpError(409, 'Etapa de contratação indisponível');
      const p = body.person ?? {};
      const person_type = ['pf', 'pj'].includes(body.person_type) ? body.person_type : q.customer_type === 'pf' ? 'pf' : 'pj';
      const document = onlyDigits(str(p.document, 20));
      const errs: string[] = [];
      if (person_type === 'pf' ? !isCPF(document) : !isCNPJ(document)) errs.push(person_type === 'pf' ? 'CPF inválido' : 'CNPJ inválido');
      const name = str(p.name, 160); if (name.length < 3) errs.push('Nome/razão social obrigatório');
      const phone = normalizePhone(str(p.phone, 30)); if (!phone) errs.push('Telefone inválido');
      const email = str(p.email, 160); if (!isEmail(email)) errs.push('E-mail inválido');
      const respDoc = onlyDigits(str(p.responsible_document, 20));
      if (person_type === 'pj') {
        if (str(p.responsible_name, 120).length < 3) errs.push('Informe o responsável legal');
        if (!isCPF(respDoc)) errs.push('CPF do responsável inválido');
      }
      const birth = str(p.birth_date, 10) || null;
      if (person_type === 'pf') {
        const b = birth ? new Date(birth + 'T12:00:00Z') : null;
        const age = b ? (Date.now() - b.getTime()) / (365.25 * 86400000) : 0;
        if (!b || isNaN(age) || age < 18 || age > 120) errs.push('Data de nascimento inválida (contratante maior de 18 anos)');
      }
      const gender = ['feminino', 'masculino', 'outro', 'nao_informar'].includes(p.gender) ? p.gender : null;
      const country = (str(p.country, 2) || 'BR').toUpperCase();
      const landlineRaw = str(p.landline, 30); const landline = landlineRaw ? onlyDigits(landlineRaw) : null;
      if (landline && !(landline.length >= 10 && landline.length <= 11)) errs.push('Telefone fixo inválido');
      const zip = onlyDigits(str(p.address_zip, 12));
      if (zip.length !== 8) errs.push('CEP inválido');
      for (const f of ['address_street', 'address_number', 'address_district', 'address_city']) if (!str(p[f], 120)) errs.push('Endereço incompleto');
      const uf = str(p.address_state, 2).toUpperCase(); if (!/^[A-Z]{2}$/.test(uf)) errs.push('UF inválida');
      const ps = await paymentSettings(tenantId);
      const payMethod = body.payment_method;
      if (!isPayMethod(payMethod) || !ps.methods[payMethod].enabled) errs.push('Escolha a forma de pagamento das mensalidades');
      // Adesão: forma própria, independente das mensalidades (sem escolha explícita, segue a das mensalidades).
      const adMethod = body.adhesion_method == null || body.adhesion_method === '' ? payMethod : body.adhesion_method;
      if (!isPayMethod(adMethod) || !ps.methods[adMethod].enabled) errs.push('Escolha a forma de pagamento da adesão');
      // Preço final da forma escolhida (ex.: boleto) antes de registrar veículos e contrato.
      if (!errs.length && !q.is_manual && payMethod !== q.payment_method) await reprice(q, { payMethod: payMethod as PayMethod });
      else if (!errs.length && q.is_manual) must(await sb.from('quotes').update({ payment_method: payMethod }).eq('id', q.id));
      q.payment_method = payMethod;
      if (!errs.length) { must(await sb.from('quotes').update({ adhesion_method: adMethod }).eq('id', q.id)); q.adhesion_method = adMethod; }
      // Cartão parcelado: só se o provedor e a empresa aceitarem a quantidade de parcelas (caso contrário, boleto ou PIX).
      if (!errs.length && payMethod === 'cartao') {
        let online = true; try { await gatewayFor(tenantId); } catch { online = false; }
        const mt = (await sb.from('quotes').select('monthly_total_cents').eq('id', q.id).single()).data as any;
        const plan = await cardPlanFor(q, Number(mt?.monthly_total_cents ?? 0));
        if (online && !plan.ok) errs.push(`${plan.reason}. Escolha boleto ou PIX para as mensalidades`);
      }
      const items = must(await sb.from('quote_items').select('*').eq('quote_id', q.id).order('sort')) as any[];
      const expected = items.reduce((s, i) => s + i.quantity, 0);
      // Veículos podem ser cadastrados agora ou depois da aprovação do pagamento (ficha individual).
      const vs = Array.isArray(body.vehicles) && body.vehicles.length ? body.vehicles.slice(0, expected) : [];
      if (vs.length && vs.length !== expected) errs.push(`Informe os dados dos ${expected} veículo(s)`);
      const plates = new Set<string>();
      for (const v of vs) {
        if (!isPlate(str(v.plate, 10))) { errs.push(`Placa inválida: ${str(v.plate, 10) || '(vazia)'}`); continue; }
        const pl = normalizePlate(v.plate); if (plates.has(pl)) errs.push(`Placa repetida: ${pl}`); plates.add(pl);
        const y = Number(v.year); if (!(y >= 1950 && y <= new Date().getFullYear() + 1)) errs.push('Ano do veículo inválido');
        if (!str(v.color, 30)) errs.push('Cor do veículo obrigatória');
        if (!items.find((i) => i.id === v.quote_item_id)) errs.push('Veículo não pertence à proposta');
      }
      // Dia de vencimento: escolhido pelo cliente somente no boleto; cartão e PIX seguem a regra configurada (ativação ou dia fixo).
      const dueDay: number | null = needsDueDay(payMethod) ? Number(body.due_day) : ps.auto_due_day;
      if (needsDueDay(payMethod) && !ps.due_days.includes(dueDay as number)) errs.push('Escolha o dia de vencimento do boleto');
      if (errs.length) throw new HttpError(422, [...new Set(errs)].join('. '));
      // Verifica distribuição por item
      if (vs.length) for (const it of items) if (vs.filter((v: any) => v.quote_item_id === it.id).length !== it.quantity) throw new HttpError(422, 'Quantidade de veículos por categoria não confere com a proposta');

      const customerRow = {
        tenant_id: tenantId, person_type, name, trade_name: optStr(p.trade_name, 160), document,
        responsible_name: person_type === 'pj' ? str(p.responsible_name, 120) : name, responsible_document: person_type === 'pj' ? respDoc : document,
        email, phone, landline, birth_date: person_type === 'pf' ? birth : null, gender: person_type === 'pf' ? gender : null, country, address_zip: zip, address_street: str(p.address_street, 160), address_number: str(p.address_number, 20),
        address_complement: optStr(p.address_complement, 80), address_district: str(p.address_district, 80), address_city: str(p.address_city, 80), address_state: uf,
        status: 'contracting',
      };
      const existing = await sb.from('customers').select('id,status').eq('tenant_id', tenantId).eq('document', document).maybeSingle();
      let customerId: string;
      if (existing.data) {
        customerId = existing.data.id;
        const { status: _s, ...upd } = customerRow;
        must(await sb.from('customers').update(existing.data.status === 'active' ? upd : customerRow).eq('id', customerId));
      } else customerId = (must(await sb.from('customers').insert(customerRow).select('id').single()) as any).id;

      must(await sb.from('vehicles').delete().eq('quote_id', q.id).in('status', ['pending_install', 'pending_data']));
      // Plano de cada unidade: as primeiras N unidades do item ficam no Premium (N = seleção por veículo).
      const used = new Map<string, number>();
      const unitPlan = (it: any) => {
        const n = used.get(it.id) ?? 0; used.set(it.id, n + 1);
        const prem = q.selected_tier === 'premium' ? (it.pricing?.premium?.appliedTier === 'premium' ? it.quantity : 0)
          : q.selected_tier === 'mixed' ? Number(q.plan_selection?.[it.pricing?.key] ?? 0) : 0;
        const tier: Tier = n < prem && it.pricing?.premium?.appliedTier === 'premium' ? 'premium' : 'essencial';
        return { tier, monthly_cents: it.pricing?.[tier]?.unitMonthly ?? null };
      };
      const vrows = vs.length ? vs.map((v: any) => {
        const it = items.find((i) => i.id === v.quote_item_id)!;
        return { tenant_id: tenantId, customer_id: customerId, quote_id: q.id, quote_item_id: it.id, category_id: it.category_id, category_name: it.category_name,
          brand_name: optStr(v.brand_name, 60) ?? it.brand_name, model_name: optStr(v.model_name, 80) ?? it.model_name, year: Number(v.year),
          plate: normalizePlate(v.plate), color: str(v.color, 30), chassis: optStr(v.chassis, 30), renavam: optStr(v.renavam, 20), ...unitPlan(it),
          status: 'pending_install', data_submitted_at: new Date().toISOString() };
      }) : items.flatMap((it) => Array.from({ length: it.quantity }, () => ({ tenant_id: tenantId, customer_id: customerId, quote_id: q.id, quote_item_id: it.id,
          category_id: it.category_id, category_name: it.category_name, brand_name: it.brand_name, model_name: it.model_name, year: it.year, ...unitPlan(it), status: 'pending_data' })));
      for (let i = 0; i < vrows.length; i += 500) {
        const r = await sb.from('vehicles').insert(vrows.slice(i, i + 500));
        if (r.error) throw new HttpError(r.error.code === '23505' ? 409 : 500, r.error.code === '23505' ? 'Placa ou chassi já cadastrado em outro contrato' : 'Falha ao registrar veículos');
      }
      const fresh = (await sb.from('quotes').select('pricing,selected_tier,adhesion_total_cents,monthly_total_cents,contract_total_cents').eq('id', q.id).single()).data as any;
      Object.assign(q, fresh);
      const n = Math.max(1, Number(q.term_months) - 1);
      const payment_terms = { method: payMethod, label: PAY_LABEL[payMethod as PayMethod], adhesion_method: q.adhesion_method, adhesion_label: ADHESION_LABEL[q.adhesion_method as PayMethod],
        adhesion_cents: fresh.adhesion_total_cents, monthly_cents: fresh.monthly_total_cents, due_day: payMethod === 'cartao' ? null : dueDay, first_month_free: true, per_vehicle: true,
        ...(payMethod === 'cartao' ? { card_plan: { installments: n, installment_cents: fresh.monthly_total_cents, total_cents: Number(fresh.monthly_total_cents) * n } } : {}),
        text: paymentTermsText(payMethod as PayMethod, payMethod === 'cartao' ? null : dueDay, q.term_months, q.adhesion_method as PayMethod) };
      must(await sb.from('quotes').update({ customer_id: customerId, document, contract_data: { person: customerRow, due_day: dueDay, payment_method: payMethod, payment_terms, submitted_at: new Date().toISOString() } }).eq('id', q.id));
      q.customer_id = customerId; q.contract_data = { ...(q.contract_data ?? {}), due_day: dueDay, payment_method: payMethod, payment_terms };
      const ready = await tryPrepareContract(q);
      if (!ready) {
        must(await sb.from('quotes').update({ contract_status: 'awaiting_template' }).eq('id', q.id));
        await notify(tenantId, 'contract_template', 'Contrato aguardando modelo oficial', `${name} — ${q.code}: dados enviados, aprove o modelo contratual para liberar o aceite.`, '/admin/contratos');
      }
      await logEvent(tenantId, q.id, 'contract_data', 'Cliente enviou os dados para o contrato');
      return { ok: true, ready };
    }
    case 'accept_contract': {
      await requireVerify(q, verify);
      if (q.contract_status !== 'awaiting_acceptance') throw new HttpError(409, 'Contrato indisponível para aceite');
      if (body.agree !== true) throw new HttpError(422, 'É necessário declarar que leu e concorda com o contrato');
      const c = (await sb.from('contracts').select('*').eq('quote_id', q.id).single()).data as any;
      if (!c || c.status !== 'awaiting_acceptance') throw new HttpError(409, 'Contrato indisponível');
      if (str(body.sha256, 80) !== c.body_sha256) throw new HttpError(409, 'O contrato foi atualizado. Recarregue a página e leia a versão atual.');
      const customer = (await sb.from('customers').select('document,name').eq('id', q.customer_id).single()).data as any;
      const doc = onlyDigits(str(body.document, 20));
      if (doc !== customer.document && doc !== onlyDigits(q.contract_data?.person?.responsible_document)) throw new HttpError(422, 'Documento não confere com o contratante');
      const acceptedName = str(body.name, 160);
      if (acceptedName.length < 3) throw new HttpError(422, 'Informe seu nome completo');
      const at = new Date().toISOString();
      if (sha256(c.rendered_body) !== c.body_sha256) throw new HttpError(409, 'Integridade do contrato não confirmada. Contate o atendimento.');
      const evidence = { method: 'aceite_eletronico_link_individual', at, server_time: at, body_sha256: c.body_sha256, body_sha256_rechecked: true,
        template_id: c.template_id, template_version: c.template_version, validation_code: c.validation_code, quote_code: q.code,
        signer: { name: acceptedName, document: doc, document_matches: doc === customer.document ? 'contratante' : 'responsavel_legal' },
        identity_checks: ['link_individual_com_token', 'codigo_whatsapp_cadastrado', 'documento_confere_com_cadastro', 'nome_informado'],
        express_consent: 'Declaro que li e concordo com o contrato e o Termo de Adesão', ip_hash: meta.ip_hash, user_agent: meta.user_agent.slice(0, 300),
        payment_terms: q.contract_data?.payment_terms ?? null };
      must(await sb.from('contracts').update({ status: 'accepted', accepted_at: at, accepted_ip_hash: meta.ip_hash, accepted_user_agent: meta.user_agent.slice(0, 300),
        accepted_name: acceptedName, accepted_document: doc, evidence, evidence_sha256: sha256(canonicalJson(evidence)) }).eq('id', c.id));
      const txid = `${q.code}ADS`.replace(/[^A-Za-z0-9]/g, '').slice(0, 25);
      const method: PayMethod = isPayMethod(q.adhesion_method) ? q.adhesion_method : isPayMethod(q.payment_method) ? q.payment_method : 'pix';
      const pay = await sb.from('payments').insert({ tenant_id: tenantId, quote_id: q.id, contract_id: c.id, customer_id: q.customer_id, kind: 'adhesion', installment: 0,
        amount_cents: q.adhesion_total_cents, txid, method }).select('*').single();
      if (pay.error && pay.error.code !== '23505') throw new HttpError(500, 'Falha ao gerar pagamento');
      // Cobrança integral da adesão gerada automaticamente após o aceite: boleto (linha digitável) ou PIX (QR Code + Copia e Cola).
      // Cartão: cobrada na autorização do cartão. Sem provedor (empresa real hoje), segue a conferência manual.
      if (pay.data) { try { await issueAdhesion(q, pay.data); } catch (e) { console.error('adesão', e); } }
      must(await sb.from('quotes').update({ contract_status: 'accepted', payment_status: 'awaiting', pipeline_stage: 'pagamento' }).eq('id', q.id));
      await logEvent(tenantId, q.id, 'contract_accepted', 'Contrato aceito eletronicamente', { sha256: c.body_sha256 });
      await notify(tenantId, 'contract_accepted', 'Contrato aceito', `${acceptedName} — ${q.code}. Aguardando pagamento da adesão (${ADHESION_LABEL[method]}).`, `/admin/orcamentos/${q.id}`);
      return { ok: true };
    }
    case 'card_authorize':
    case 'card_update': {
      await requireVerify(q, verify);
      if (action === 'card_update') return updateCard(q, parseCard(body));
      if ((q.adhesion_method ?? q.payment_method) !== 'cartao') throw new HttpError(409, 'A forma de pagamento da adesão não é cartão');
      const card = parseCard(body);
      if (q.contract_status !== 'accepted') throw new HttpError(409, 'Assine o contrato antes do pagamento');
      await rateLimit(`card:${q.id}`, 8, 3600);
      return authorizeCard(q, card);
    }
    case 'card_plan_authorize': {
      await requireVerify(q, verify);
      await rateLimit(`cardplan:${q.id}`, 8, 3600);
      return authorizeCardPlan(q, body.use_saved === true ? null : parseCard(body));
    }
    case 'boleto_issue': {
      await requireVerify(q, verify);
      await rateLimit(`boleto:${q.id}`, 20, 3600);
      const pay = (await sb.from('payments').select('*').eq('id', str(body.payment_id, 40)).eq('quote_id', q.id).maybeSingle()).data as any;
      if (!pay || pay.status !== 'awaiting' || pay.method !== 'boleto') throw new HttpError(409, 'Esta cobrança não está em aberto');
      return { ok: true, ...(await issueBoleto(q, pay, await gatewayFor(tenantId))) };
    }
    case 'pix_issue': {
      await requireVerify(q, verify);
      await rateLimit(`pix:${q.id}`, 30, 3600);
      const pay = (await sb.from('payments').select('*').eq('id', str(body.payment_id, 40)).eq('quote_id', q.id).maybeSingle()).data as any;
      if (!pay || pay.status !== 'awaiting' || pay.method !== 'pix') throw new HttpError(409, 'Esta cobrança não está em aberto');
      return { ok: true, ...(await issuePix(pay, await gatewayFor(tenantId))) };
    }
    case 'method_change':
    case 'card_cancel': {
      await requireVerify(q, verify);
      if (q.contract_status !== 'accepted') throw new HttpError(409, 'Disponível depois da contratação');
      await rateLimit(`method:${q.id}`, 6, 3600);
      // Mensalidades já parceladas no cartão: cancelamento e estorno somente pela equipe (financeiro).
      if (await hasActiveCardPlan(q.id)) throw new HttpError(409, 'As mensalidades já estão parceladas no cartão. Cancelamento e estorno são feitos pela equipe Rastrek.');
      if (action === 'card_cancel') throw new HttpError(409, 'Não há cobrança recorrente no cartão');
      // Antes da autorização do parcelado (ex.: limite insuficiente): mensalidades passam para boleto ou PIX, com o preço da nova forma confirmado pelo cliente.
      const to = str(body.method, 10);
      if (q.payment_method !== 'cartao' || (to !== 'pix' && to !== 'boleto')) throw new HttpError(409, 'Troca indisponível. Fale com a equipe Rastrek.');
      const ps = await paymentSettings(tenantId);
      if (!ps.methods[to].enabled) throw new HttpError(409, 'Forma de pagamento indisponível');
      const dueDay = to === 'boleto' ? Number(body.due_day) : ps.auto_due_day;
      if (to === 'boleto' && !ps.due_days.includes(dueDay as number)) throw new HttpError(422, 'Escolha o dia de vencimento do boleto');
      const before = Number(q.monthly_total_cents);
      if (!q.is_manual) await reprice(q, { payMethod: to }); else must(await sb.from('quotes').update({ payment_method: to }).eq('id', q.id));
      const fresh = (await sb.from('quotes').select('monthly_total_cents,adhesion_total_cents,term_months,adhesion_method').eq('id', q.id).single()).data as any;
      if (body.confirm_monthly != null && Number(body.confirm_monthly) !== Number(fresh.monthly_total_cents)) {
        if (!q.is_manual) await reprice(q, { payMethod: 'cartao' });
        throw new HttpError(409, 'O valor da mensalidade mudou. Recarregue a página e confira.');
      }
      const terms = { ...(q.contract_data?.payment_terms ?? {}), method: to, label: PAY_LABEL[to as PayMethod], monthly_cents: fresh.monthly_total_cents, due_day: dueDay, card_plan: null,
        text: paymentTermsText(to as PayMethod, dueDay, fresh.term_months, fresh.adhesion_method), changed_after_acceptance: { from: 'cartao', at: new Date().toISOString(), by: staff ? 'equipe' : 'cliente', monthly_before: before } };
      must(await sb.from('quotes').update({ payment_method: to, contract_data: { ...(q.contract_data ?? {}), due_day: dueDay, payment_method: to, payment_terms: terms } }).eq('id', q.id));
      await logEvent(tenantId, q.id, 'payment_method_changed', `Mensalidades: cartão parcelado → ${PAY_LABEL[to as PayMethod]} (${staff ? 'equipe' : 'cliente'}), ${fmtBRL(before)} → ${fmtBRL(Number(fresh.monthly_total_cents))}/mês. Registro de alteração após o aceite (aditivo pendente de revisão jurídica).`, { to, due_day: dueDay }, staff ? 'staff' : 'client');
      await releaseInstallation({ id: q.id });
      return { ok: true, monthly_cents: fresh.monthly_total_cents };
    }
    case 'proof_upload_url': {
      await requireVerify(q, verify);
      await rateLimit(`proof:${q.id}`, 10, 3600);
      const mime = str(body.mime, 40); const size = Number(body.size);
      if (!PROOF_MIME[mime]) throw new HttpError(422, 'Envie PDF, JPG ou PNG');
      if (!(size > 0 && size <= 5 * 1024 * 1024)) throw new HttpError(422, 'Arquivo deve ter até 5 MB');
      const pay = (await sb.from('payments').select('id,status').eq('quote_id', q.id).eq('kind', 'adhesion').maybeSingle()).data as any;
      if (!pay || !['awaiting', 'rejected'].includes(pay.status)) throw new HttpError(409, 'Pagamento não está aguardando comprovante');
      const path = `${tenantId}/${q.id}/${Date.now()}-${randomCode(6)}.${PROOF_MIME[mime]}`;
      const r = await sb.storage.from('payment-proofs').createSignedUploadUrl(path);
      if (r.error) throw new HttpError(500, 'Falha ao preparar envio');
      return { ok: true, path, token: r.data.token, signedUrl: r.data.signedUrl };
    }
    case 'proof_confirm': {
      await requireVerify(q, verify);
      const path = str(body.path, 200);
      if (!path.startsWith(`${tenantId}/${q.id}/`)) throw new HttpError(422, 'Arquivo inválido');
      const pay = (await sb.from('payments').select('id,status').eq('quote_id', q.id).eq('kind', 'adhesion').maybeSingle()).data as any;
      if (!pay || !['awaiting', 'rejected'].includes(pay.status)) throw new HttpError(409, 'Pagamento não está aguardando comprovante');
      const dl = await sb.storage.from('payment-proofs').download(path);
      if (dl.error || !dl.data) throw new HttpError(422, 'Arquivo não encontrado. Envie novamente.');
      const buf = Buffer.from(await dl.data.arrayBuffer());
      const mime = sniffMime(buf);
      if (!mime || buf.length > 5 * 1024 * 1024) { await sb.storage.from('payment-proofs').remove([path]); throw new HttpError(422, 'Arquivo inválido. Envie PDF, JPG ou PNG de até 5 MB.'); }
      const hash = sha256(buf);
      const ins = await sb.from('payment_proofs').insert({ tenant_id: tenantId, payment_id: pay.id, storage_path: path, mime, size_bytes: buf.length, sha256: hash });
      if (ins.error) {
        await sb.storage.from('payment-proofs').remove([path]);
        if (ins.error.code === '23505') throw new HttpError(409, 'Este comprovante já foi enviado anteriormente.');
        throw new HttpError(500, 'Falha ao registrar comprovante');
      }
      must(await sb.from('payments').update({ status: 'proof_received', rejection_reason: null }).eq('id', pay.id));
      must(await sb.from('quotes').update({ payment_status: 'proof_received' }).eq('id', q.id));
      await logEvent(tenantId, q.id, 'proof_received', 'Cliente enviou comprovante PIX');
      await notify(tenantId, 'proof_received', 'Comprovante PIX recebido', `${q.company_name || q.contact_name} — ${q.code}. Confira a entrada no banco antes de aprovar.`, '/admin/pagamentos');
      return { ok: true };
    }
    case 'submit_vehicle': {
      await requireVerify(q, verify);
      if (q.payment_status !== 'approved') throw new HttpError(409, 'O cadastro dos veículos é liberado após a aprovação do pagamento');
      const id = str(body.vehicle_id, 40);
      const v = (await sb.from('vehicles').select('id,status,quote_id').eq('id', id).eq('quote_id', q.id).maybeSingle()).data as any;
      if (!v) throw new HttpError(404, 'Veículo não encontrado');
      if (v.status === 'active') throw new HttpError(409, 'Veículo já instalado; fale com a equipe para alterar');
      const { errs, row } = vehicleFields(body.vehicle ?? {});
      if (errs.length) throw new HttpError(422, [...new Set(errs)].join('. '));
      const r = await sb.from('vehicles').update({ ...row, status: 'pending_install', data_submitted_at: new Date().toISOString() }).eq('id', id);
      if (r.error) throw new HttpError(r.error.code === '23505' ? 409 : 500, r.error.code === '23505' ? 'Placa ou chassi já cadastrado' : 'Falha ao salvar o veículo');
      const pending = (await sb.from('vehicles').select('id', { count: 'exact', head: true }).eq('quote_id', q.id).eq('status', 'pending_data')).count ?? 0;
      await logEvent(tenantId, q.id, 'vehicle_data', `Cliente cadastrou o veículo ${row.plate ?? row.chassis}`);
      if (!pending) await notify(tenantId, 'vehicles_ready', 'Cadastro de veículos concluído', `${q.company_name || q.contact_name} — ${q.code}: pronto para agendar a instalação.`, '/admin/instalacoes');
      return { ok: true, pending };
    }
    case 'vehicle_doc_upload_url':
    case 'vehicle_doc_confirm': {
      await requireVerify(q, verify);
      if (q.payment_status !== 'approved') throw new HttpError(409, 'Documentos são enviados após a aprovação do pagamento');
      const id = str(body.vehicle_id, 40); const kind = str(body.kind, 20) as (typeof VEHICLE_DOCS)[number];
      if (!VEHICLE_DOCS.includes(kind)) throw new HttpError(422, 'Tipo de documento inválido');
      const v = (await sb.from('vehicles').select('id,doc_paths').eq('id', id).eq('quote_id', q.id).maybeSingle()).data as any;
      if (!v) throw new HttpError(404, 'Veículo não encontrado');
      if (action === 'vehicle_doc_upload_url') {
        await rateLimit(`vdoc:${q.id}`, 60, 3600);
        const mime = str(body.mime, 40); const size = Number(body.size);
        if (!DOC_MIME[mime]) throw new HttpError(422, 'Envie PDF, JPG, PNG ou WEBP');
        if (!(size > 0 && size <= MAX_DOC)) throw new HttpError(422, 'Arquivo deve ter até 10 MB');
        const path = `${tenantId}/vehicles/${id}/${kind}-${Date.now()}-${randomCode(6)}.${DOC_MIME[mime]}`;
        const r = await sb.storage.from('ops-files').createSignedUploadUrl(path);
        if (r.error) throw new HttpError(500, 'Falha ao preparar envio');
        return { ok: true, path, token: r.data.token, signedUrl: r.data.signedUrl };
      }
      const path = str(body.path, 220);
      if (!path.startsWith(`${tenantId}/vehicles/${id}/${kind}-`)) throw new HttpError(422, 'Arquivo inválido');
      const dl = await sb.storage.from('ops-files').download(path);
      if (dl.error || !dl.data) throw new HttpError(422, 'Arquivo não encontrado. Envie novamente.');
      const buf = Buffer.from(await dl.data.arrayBuffer());
      if (!sniffMime(buf) || buf.length > MAX_DOC) { await sb.storage.from('ops-files').remove([path]); throw new HttpError(422, 'Arquivo inválido. Envie PDF, JPG, PNG ou WEBP de até 10 MB.'); }
      must(await sb.from('vehicles').update({ doc_paths: { ...(v.doc_paths ?? {}), [kind]: path } }).eq('id', id));
      await logEvent(tenantId, q.id, 'vehicle_doc', `Documento enviado (${kind})`);
      return { ok: true };
    }
    default:
      throw new HttpError(400, 'Ação desconhecida');
  }
}

/** Gera novo link de acesso (o anterior deixa de funcionar). */
export async function regenerateLink(quoteId: string) {
  const token = newToken();
  const sb = db();
  const q = (await sb.from('quotes').select('id,tenant_id,link_expires_at').eq('id', quoteId).single()).data as any;
  const s = (await sb.from('tenant_settings').select('link_expiry_days').eq('tenant_id', q.tenant_id).single()).data as any;
  must(await sb.from('quotes').update({ token_hash: sha256(token), link_expires_at: new Date(Date.now() + s.link_expiry_days * DAY).toISOString() }).eq('id', quoteId));
  return token;
}

/** Consulta pública do código de validação: confirma autenticidade sem expor dados pessoais. */
export async function validateContractCode(tenantId: string, raw: string) {
  const code = raw.toUpperCase().replace(/[^A-Z0-9-]/g, '').slice(0, 20);
  if (!/^[A-Z0-9]{4}-[A-Z0-9]{4}-[A-Z0-9]{4}$/.test(code)) throw new HttpError(422, 'Código inválido');
  const c = (await db().from('contracts').select('status,template_version,created_at,accepted_at,body_sha256,evidence_sha256,accepted_name,quote_id').eq('tenant_id', tenantId).eq('validation_code', code).maybeSingle()).data as any;
  if (!c) return { found: false };
  const qc = (await db().from('quotes').select('code').eq('id', c.quote_id).maybeSingle()).data as any;
  const initials = (c.accepted_name ?? '').split(/\s+/).filter(Boolean).map((w: string) => w[0].toUpperCase() + '.').join(' ');
  return { found: true, code, status: c.status, template_version: c.template_version, issued_at: c.created_at, accepted_at: c.accepted_at,
    body_sha256: c.body_sha256, evidence_sha256: c.evidence_sha256, signer_initials: initials || null, proposal: qc?.code ?? null };
}

/** Prévia de demonstração do modelo: preços reais da tabela, contratante e veículos fictícios identificados como tal. */
export async function adminContractPreview(tenantId: string, body: any) {
  const sb = db();
  const tpl = (await sb.from('contract_templates').select('id,name,version,body,status').eq('id', str(body.template_id, 40)).eq('tenant_id', tenantId).maybeSingle()).data as any;
  if (!tpl) throw new HttpError(404, 'Modelo não encontrado');
  const pj = body.person === 'pj'; const term = Number(body.term) === 24 ? 24 : 12; const fleet = body.scenario === 'frota300';
  const [cfg, bundle] = await Promise.all([loadPricingConfig(tenantId), tenantBundle(tenantId)]);
  const cat = (slug: string) => cfg.categories.find((c: any) => c.slug === slug && c.active);
  const plan: [string, number, number][] = fleet ? [['carro', 200, 80], ['caminhonete-suv', 60, 60], ['moto', 40, 0]] : [['moto', 1, 0], ['carro', 1, 1], ['caminhonete-suv', 1, 1], ['caminhao', 1, 0]];
  const used = plan.filter(([s]) => cat(s));
  const items: QuoteItemInput[] = used.map(([s, n], i) => ({ key: `i${i}`, category_id: cat(s)!.id, quantity: n }));
  const selection: Selection = Object.fromEntries(used.map(([, , p], i) => [`i${i}`, p]));
  const { pr, sel, plan: tier } = pricingBundle(cfg, items, 'conventional' as Channel, term, selection);
  const mixed = composeTier(pr.tiers.essencial, pr.tiers.premium, sel, term) as any;
  (pr.tiers as any).mixed = mixed;
  const q = { code: 'DEMONSTRACAO', term_months: term, selected_tier: tier, pricing: pr, contract_data: { due_day: 10 } };
  const customer = pj
    ? { person_type: 'pj', name: 'EMPRESA DEMONSTRAÇÃO LTDA (DADOS FICTÍCIOS)', trade_name: 'Demonstração', document: '00000000000000', responsible_name: 'Responsável Fictício', responsible_document: '00000000000',
        phone: '00000000000', email: 'demonstracao@exemplo.invalid', address_street: 'Rua Fictícia', address_number: '0', address_district: 'Centro', address_city: 'Cidade Exemplo', address_state: 'BA', address_zip: '00000000' }
    : { person_type: 'pf', name: 'CLIENTE DEMONSTRAÇÃO (DADOS FICTÍCIOS)', document: '00000000000', phone: '00000000000', email: 'demonstracao@exemplo.invalid',
        address_street: 'Rua Fictícia', address_number: '0', address_district: 'Centro', address_city: 'Cidade Exemplo', address_state: 'BA', address_zip: '00000000' };
  const vehicles: any[] = [];
  mixed.lines.forEach((l: any) => { for (let u = 0; u < l.quantity; u++) vehicles.push({ plate: `DEM${String(vehicles.length + 1).padStart(4, '0')}`, brand_name: 'Veículo fictício', model_name: l.category_name, category_name: l.category_name, tier: l.appliedTier, monthly_cents: l.unitMonthly }); });
  const { text, missing } = renderContract(tpl.body, contractVars(q, bundle, customer, vehicles, { code: 'DEMO-SEM-VALOR', version: tpl.version, name: tpl.name }));
  return { text, missing, required_missing: missing.filter((k) => REQUIRED_FIELDS.includes(k)), template: { name: tpl.name, version: tpl.version, status: tpl.status },
    totals: { vehicles: vehicles.length, premium: vehicles.filter((v) => v.tier === 'premium').length, adhesion: mixed.adhesion, monthly: mixed.monthly, contractTotal: mixed.contractTotal, available: mixed.available, reason: mixed.reason ?? null } };
}

/** Prévia do contrato com os dados reais do orçamento (modelo aprovado ou, na falta, o rascunho mais recente). Não grava nada. */
export async function quoteContractPreview(tenantId: string, quoteId: string) {
  const sb = db();
  const q = (await sb.from('quotes').select('*').eq('id', quoteId).eq('tenant_id', tenantId).maybeSingle()).data as any;
  if (!q) throw new HttpError(404, 'Orçamento não encontrado');
  const existing = (await sb.from('contracts').select('status,validation_code,body_sha256,rendered_body,template_version,accepted_at').eq('quote_id', q.id).maybeSingle()).data as any;
  if (existing) return { contract: existing, preview: null };
  const tpls = must(await sb.from('contract_templates').select('id,name,version,body,status').eq('tenant_id', tenantId).in('status', ['approved', 'draft']).order('version', { ascending: false })) as any[];
  const tpl = tpls.find((t) => t.status === 'approved') ?? tpls[0];
  if (!tpl) throw new HttpError(409, 'Nenhum modelo contratual cadastrado');
  if (!q.selected_tier) throw new HttpError(409, 'Escolha os planos e o prazo antes da prévia do contrato');
  const [bundle, customer, vehicles] = await Promise.all([tenantBundle(tenantId),
    q.customer_id ? sb.from('customers').select('*').eq('id', q.customer_id).single().then((r) => r.data) : Promise.resolve(null),
    sb.from('vehicles').select('*').eq('quote_id', q.id).order('created_at').then((r) => r.data ?? [])]);
  const { text, missing } = renderContract(tpl.body, contractVars(q, bundle, customer, vehicles as any[], { code: 'PREVIA-SEM-VALOR', version: tpl.version, name: tpl.name }));
  return { contract: null, preview: { text, missing, required_missing: missing.filter((k) => REQUIRED_FIELDS.includes(k)), template: { name: tpl.name, version: tpl.version, status: tpl.status } } };
}
