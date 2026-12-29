import type { Context } from '@netlify/functions';
import { runBilling, simulateBoletoPaid, handleWebhook, refundCardPlan } from './_lib/billing';
import { db, json, HttpError, resolveTenant, readJson, clientIp, ipHash, rateLimit, must, loadPricingConfig, str, optStr, sha256 } from './_lib/core';
import { deliverOutbox } from './_lib/email';
import { createQuote, validateQuoteInput, getProposal, proposalAction, regenerateLink, validateContractCode, adminContractPreview, staffAction, quoteContractPreview, isDemoTenant } from './_lib/quotes';
import { priceQuote, channelFor } from '../../src/shared/pricing';

export const config = { path: '/api/*' };

async function publicConfig(req: Request) {
  const tenant = await resolveTenant(req);
  const sb = db();
  const t = tenant.id;
  const [s, cats, brands, models, prices, benefits, campaigns, faqs, partners, offers] = await Promise.all([
    sb.from('tenant_settings').select('*').eq('tenant_id', t).single(),
    sb.from('vehicle_categories').select('id,slug,name,kind,pricing_mode,premium_enabled,generic_image_url,sort').eq('tenant_id', t).eq('active', true).order('sort'),
    sb.from('vehicle_brands').select('id,name,logo_url').eq('tenant_id', t).eq('active', true).order('name'),
    sb.from('vehicle_models').select('id,brand_id,category_id,name,generation,year_from,year_to,image_url').eq('tenant_id', t).eq('active', true).order('name'),
    sb.from('price_rules').select('category_id,tier,channel,term_months,monthly_cents,adhesion_cents').eq('tenant_id', t).eq('active', true),
    sb.from('benefits').select('scope,title,description,conditional,condition_note,icon,sort').eq('tenant_id', t).eq('active', true).order('sort'),
    sb.from('campaigns').select('name,headline,description,starts_at,ends_at').eq('tenant_id', t).eq('active', true),
    sb.from('faqs').select('question,answer,sort').eq('tenant_id', t).eq('active', true).order('sort'),
    sb.from('partners').select('id,slug,name,description,website,logo_url,channel').eq('tenant_id', t).eq('active', true),
    sb.from('partner_offers').select('id,partner_id,name,sort').eq('tenant_id', t).eq('active', true).order('sort'), // sem preço
  ]);
  const st = must(s) as any;
  // Só entram no público categorias ativas e canais de parceiros ativos (parceria não divulgada não aparece nem pelo preço).
  const catIdSet = new Set(((cats.data ?? []) as any[]).map((c) => c.id));
  const channels = new Set(['conventional', ...((partners.data ?? []) as any[]).map((p) => p.channel)]);
  // "A partir de": menor mensalidade e adesão por categoria/plano (preços públicos de tabela)
  const from: Record<string, any> = {};
  for (const p of (prices.data ?? []) as any[]) {
    if (!catIdSet.has(p.category_id) || !channels.has(p.channel)) continue;
    const k = `${p.category_id}:${p.tier}`;
    const cur = from[k] ?? { category_id: p.category_id, tier: p.tier, monthly: Infinity, conventional_monthly: Infinity, adhesion: Number(p.adhesion_cents), conventional_by_term: {} };
    cur.monthly = Math.min(cur.monthly, Number(p.monthly_cents));
    if (p.channel === 'conventional') { cur.conventional_monthly = Math.min(cur.conventional_monthly, Number(p.monthly_cents)); cur.conventional_by_term[p.term_months] = Number(p.monthly_cents); }
    cur.adhesion = Math.min(cur.adhesion, Number(p.adhesion_cents));
    from[k] = cur;
  }
  const now = new Date();
  const campaign = ((campaigns.data ?? []) as any[]).find((c) => (!c.starts_at || new Date(c.starts_at) <= now) && (!c.ends_at || new Date(c.ends_at) >= now)) ?? null;
  return json({
    tenant: { slug: tenant.slug, name: tenant.name },
    company: { tow_image_url: st.tow_image_url ?? null, tow_image_credit: st.tow_image_credit ?? null, name: st.brand_name, slogan: st.slogan, about: st.about_text, whatsapp: st.whatsapp, email: st.email, phone: st.phone, address: st.address,
      city: st.city, state: st.state, instagram: st.instagram, website: st.website, logo_url: st.logo_url, logo_light_url: st.logo_light_url,
      legal_name: (tenant as any).legal_name ?? null, document: (tenant as any).document ?? null },
    rules: { allowed_terms: st.allowed_terms, conventional_terms: st.conventional_terms ?? st.allowed_terms, default_term: st.default_term, partner_validation_hours: st.partner_validation_hours,
      proposal_validity_days: st.proposal_validity_days, consent_text: st.consent_text, consent_version: st.consent_version, privacy_text: st.privacy_text },
    categories: cats.data ?? [], brands: brands.data ?? [], models: ((models.data ?? []) as any[]).filter((m) => catIdSet.has(m.category_id)),
    fromPrices: Object.values(from).map((f: any) => ({ ...f, conventional_monthly: Number.isFinite(f.conventional_monthly) ? f.conventional_monthly : null })),
    benefits: benefits.data ?? [], campaign, faqs: faqs.data ?? [],
    partners: ((partners.data ?? []) as any[]).map((p) => ({ ...p, offers: ((offers.data ?? []) as any[]).filter((o) => o.partner_id === p.id).map((o) => ({ id: o.id, name: o.name })) })),
  }, 200, { 'cache-control': 'public, max-age=60', vary: 'x-tenant', 'netlify-vary': 'query,header=x-tenant' });
}

// ---------- Admin (JWT do Supabase + perfil no tenant) ----------
async function staff(req: Request, tenantId: string, roles: string[]) {
  const auth = req.headers.get('authorization')?.replace(/^Bearer\s+/i, '');
  if (!auth) throw new HttpError(401, 'Não autenticado');
  const u = await db().auth.getUser(auth);
  if (u.error || !u.data.user) throw new HttpError(401, 'Sessão inválida');
  const uid = u.data.user.id;
  // Painel exclusivo: somente o e-mail do proprietário (ADMIN_EMAIL) tem acesso administrativo.
  const allowed = (process.env.ADMIN_EMAIL ?? 'rastrekoeste@gmail.com').toLowerCase();
  if ((u.data.user.email ?? '').toLowerCase() !== allowed && !(await isDemoTenant(tenantId))) throw new HttpError(403, 'Acesso restrito ao proprietário');
  const pend = await db().rpc('password_change_pending_for', { p_user: uid });
  if (pend.data === true) throw new HttpError(403, 'Troque a senha provisória antes de usar o painel');
  const [m, pa] = await Promise.all([
    db().from('tenant_members').select('role,active').eq('tenant_id', tenantId).eq('user_id', uid).maybeSingle(),
    db().from('platform_admins').select('user_id').eq('user_id', uid).maybeSingle(),
  ]);
  const role = pa.data ? 'owner' : m.data?.active ? m.data.role : null;
  if (!role || !roles.includes(role)) throw new HttpError(403, 'Sem permissão');
  return { uid, role, email: u.data.user.email };
}

async function tenantById(id: string) {
  const t = await db().from('tenants').select('id,slug,name,code_prefix,status').eq('id', id).maybeSingle();
  if (!t.data) throw new HttpError(404, 'Empresa não encontrada');
  return t.data;
}

async function adminRoute(req: Request, path: string) {
  const body = req.method === 'POST' ? await readJson(req) : {};
  const tenantId = str(body.tenant_id ?? new URL(req.url).searchParams.get('tenant_id'), 40);
  if (!tenantId) throw new HttpError(400, 'tenant_id obrigatório');

  if (path === 'admin/preview') {
    const who = await staff(req, tenantId, ['owner', 'commercial', 'financial']);
    const cfg = await loadPricingConfig(tenantId);
    const items = (Array.isArray(body.items) ? body.items : []).slice(0, 50).map((i: any, idx: number) => ({ key: `i${idx}`, category_id: str(i.category_id, 40), quantity: Math.max(1, Math.trunc(Number(i.quantity) || 1)), year: Number(i.year) >= 1950 && Number(i.year) <= new Date().getFullYear() + 1 ? Math.trunc(Number(i.year)) : null }));
    const r = priceQuote(cfg, { items, channel: channelFor(body.partner_link ?? 'none'), term: Number(body.term) || cfg.settings.default_term,
      manualDiscountBp: Number(body.manualDiscountBp) || 0, overrides: Array.isArray(body.overrides) ? body.overrides : undefined });
    if (who.role === 'commercial') { // comercial não vê custos/margens, apenas se a oferta é válida
      for (const t of ['essencial', 'premium'] as const) for (const l of r.tiers[t].lines) (l as any).internal = { ok: l.internal.ok };
      for (const t of ['essencial', 'premium'] as const) (r.tiers[t] as any).internal = { ok: r.tiers[t].internal.ok };
    }
    return json({ result: r, role: who.role });
  }
  if (path === 'admin/quote') {
    const who = await staff(req, tenantId, ['owner', 'commercial']);
    const input = validateQuoteInput({ ...body, consent: true });
    const marginOverride = body.marginOverride === true;
    if (marginOverride && who.role !== 'owner') throw new HttpError(403, 'Somente o proprietário pode liberar proposta abaixo da margem mínima');
    if (Array.isArray(body.overrides) && body.overrides.length && who.role !== 'owner') throw new HttpError(403, 'Somente o proprietário pode definir preços manuais');
    const tenant = await tenantById(tenantId);
    const r = await createQuote(tenant, input, { manual: { user_id: who.uid, manualDiscountBp: Number(body.manualDiscountBp) || 0,
      overrides: Array.isArray(body.overrides) ? body.overrides : undefined, marginOverride, notes: optStr(body.notes, 2000) ?? undefined } });
    return json(r);
  }
  if (path === 'admin/act') {
    await staff(req, tenantId, ['owner', 'commercial']);
    return json(await staffAction(tenantId, str(body.quote_id, 40), body, { ip_hash: ipHash(clientIp(req)), user_agent: req.headers.get('user-agent') ?? '' }));
  }
  if (path === 'admin/quote-contract') {
    await staff(req, tenantId, ['owner', 'commercial', 'financial']);
    return json(await quoteContractPreview(tenantId, str(body.quote_id, 40)));
  }
  if (path === 'admin/contract-preview') {
    await staff(req, tenantId, ['owner']);
    return json(await adminContractPreview(tenantId, body));
  }
  if (path === 'admin/emails/send') {
    const who = await staff(req, tenantId, ['owner']);
    await rateLimit(`emails:${who.uid}`, 30, 3600);
    return json(await deliverOutbox(tenantId));
  }
  if (path === 'admin/billing/run') {
    // Rotina de cobrança (cartão recorrente e emissão de boletos). Só existe provedor simulado, na empresa de demonstração.
    await staff(req, tenantId, ['owner', 'financial']);
    const asOf = /^\d{4}-\d{2}-\d{2}$/.test(str(body.as_of, 10)) ? str(body.as_of, 10) : undefined;
    return json(await runBilling(tenantId, asOf));
  }
  if (path === 'admin/billing/method') {
    // Mensalidades no cartão ainda não autorizadas (ex.: limite insuficiente): troca para PIX ou boleto pela ficha do cliente.
    await staff(req, tenantId, ['owner', 'financial', 'commercial']);
    const method = str(body.method, 10) === 'boleto' ? 'boleto' : 'pix';
    return json(await staffAction(tenantId, str(body.quote_id, 40), { action: 'method_change', method, due_day: body.due_day ?? null }, { ip_hash: ipHash(clientIp(req)), user_agent: req.headers.get('user-agent') ?? '' }));
  }
  if (path === 'admin/billing/plan-refund') {
    // Estorno (parcial ou total) do parcelado no cartão pedido no cancelamento de serviço. Somente provedor simulado (demonstração).
    const who = await staff(req, tenantId, ['owner', 'financial']);
    await rateLimit(`planrefund:${who.uid}`, 30, 3600);
    return json(await refundCardPlan(tenantId, str(body.plan_id, 40), who.email ?? 'equipe'));
  }
  if (path === 'admin/billing/boleto-paid') {
    await staff(req, tenantId, ['owner', 'financial']);
    return json(await simulateBoletoPaid(tenantId, str(body.payment_id, 40)));
  }
  if (path === 'admin/link') {
    await staff(req, tenantId, ['owner', 'commercial']);
    const q = await db().from('quotes').select('id,tenant_id').eq('id', str(body.quote_id, 40)).maybeSingle();
    if (!q.data || q.data.tenant_id !== tenantId) throw new HttpError(404, 'Orçamento não encontrado');
    return json({ token: await regenerateLink(q.data.id) });
  }
  if (path === 'admin/invite') {
    const who = await staff(req, tenantId, ['owner']);
    const email = str(body.email, 160).toLowerCase(); const role = str(body.role, 20);
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new HttpError(422, 'E-mail inválido');
    if (!['owner', 'commercial', 'financial', 'installer'].includes(role)) throw new HttpError(422, 'Perfil inválido');
    await rateLimit(`invite:${who.uid}`, 20, 3600);
    const origin = new URL(req.url).origin;
    let userId: string | null = null;
    const inv = await db().auth.admin.inviteUserByEmail(email, { redirectTo: `${origin}/admin/definir-senha` });
    if (inv.error) {
      // usuário já existente: localiza pelo e-mail
      const list = await db().auth.admin.listUsers({ page: 1, perPage: 1000 });
      userId = list.data?.users.find((u) => u.email?.toLowerCase() === email)?.id ?? null;
      if (!userId) throw new HttpError(422, `Não foi possível convidar: ${inv.error.message}`);
    } else userId = inv.data.user?.id ?? null;
    must(await db().from('tenant_members').upsert({ tenant_id: tenantId, user_id: userId, role, email, display_name: optStr(body.display_name, 80), active: true }, { onConflict: 'tenant_id,user_id' }));
    return json({ ok: true });
  }
  throw new HttpError(404, 'Rota não encontrada');
}

export default async (req: Request, context: Context) => {
  const url = new URL(req.url);
  const path = url.pathname.replace(/^\/(api|\.netlify\/functions\/api)\/?/, '').replace(/\/$/, '');
  try {
    if (req.method === 'POST') {
      const origin = req.headers.get('origin');
      if (origin && new URL(origin).host !== url.host && !process.env.ALLOW_CROSS_ORIGIN && !path.startsWith('webhooks/')) throw new HttpError(403, 'Origem não permitida');
    }
    const ip = clientIp(req, context?.ip);
    const ih = ipHash(ip);
    const ua = req.headers.get('user-agent') ?? '';

    if (path === 'config' && req.method === 'GET') return await publicConfig(req);
    if (path === 'validar' && req.method === 'GET') {
      await rateLimit(`validar:${ih}`, 30, 3600);
      const tenant = await resolveTenant(req);
      return json(await validateContractCode(tenant.id, url.searchParams.get('codigo') ?? ''));
    }

    if (path === 'visit' && req.method === 'POST') {
      const tenant = await resolveTenant(req);
      await rateLimit(`visit:${ih}`, 30, 3600);
      const b = await readJson(req, 4000);
      await db().from('visits').insert({ tenant_id: tenant.id, ref_code: optStr(b.ref, 40)?.toLowerCase() ?? null, utm_source: optStr(b.utm_source, 80),
        utm_medium: optStr(b.utm_medium, 80), utm_campaign: optStr(b.utm_campaign, 80), path: optStr(b.path, 200), visitor_hash: sha256(ih + new Date().toDateString()) });
      return json({ ok: true });
    }

    if (path === 'quotes' && req.method === 'POST') {
      const tenant = await resolveTenant(req);
      const b = await readJson(req);
      // Antispam: honeypot + tempo mínimo de preenchimento + limites por IP e telefone
      if (str(b.website, 100)) throw new HttpError(400, 'Não foi possível processar');
      if (Number(b.elapsed_ms) > 0 && Number(b.elapsed_ms) < 4000) throw new HttpError(400, 'Preenchimento muito rápido. Tente novamente.');
      await rateLimit(`quote:ip:${ih}`, 12, 3600);
      const input = validateQuoteInput(b, { requireYear: true });
      await rateLimit(`quote:tel:${tenant.id}:${input.whatsapp}`, 8, 86400);
      const r = await createQuote(tenant, input, { ip_hash: ih, user_agent: ua });
      return json({ token: r.token, code: r.code });
    }

    // Aviso de pagamento do provedor: autenticado por assinatura HMAC do corpo; cada evento é processado uma única vez.
    const wh = path.match(/^webhooks\/pagamentos\/([a-z]+)$/);
    if (wh && req.method === 'POST') {
      await rateLimit(`webhook:${ih}`, 600, 600);
      const raw = await req.text(); if (raw.length > 20000) throw new HttpError(413, 'Corpo muito grande');
      return json(await handleWebhook(wh[1], raw, req.headers.get('x-signature')));
    }

    const pm = path.match(/^proposal\/([A-Za-z0-9_-]+)$/);
    if (pm) {
      await rateLimit(`prop:${ih}`, 120, 600);
      if (req.method === 'GET') return json(await getProposal(pm[1], req.headers.get('x-verify')));
      if (req.method === 'POST') return json(await proposalAction(pm[1], await readJson(req), { ip_hash: ih, user_agent: ua }));
    }

    if (path.startsWith('admin/')) return await adminRoute(req, path);
    throw new HttpError(404, 'Rota não encontrada');
  } catch (e: any) {
    if (e instanceof HttpError) return json({ error: e.message, code: e.code }, e.status);
    console.error(e);
    return json({ error: 'Erro interno. Tente novamente em instantes.' }, 500);
  }
};
