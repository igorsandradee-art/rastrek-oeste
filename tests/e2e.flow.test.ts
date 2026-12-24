// Integração ponta a ponta do backend sobre Postgres real (migrações + RLS + triggers).
// Executar: E2E_DATABASE_URL=postgres://... npx vitest run tests/e2e.flow.test.ts
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { pgSupabase } from './helpers/pgSupabase';
import { __setDb } from '../netlify/functions/_lib/core';
import handler from '../netlify/functions/api';

const URL_DB = process.env.E2E_DATABASE_URL;
// A jornada completa exige contratação liberada; o bloqueio padrão (demonstração) é testado à parte.
process.env.BLOCK_CONTRACTING = 'false';
const d = URL_DB ? describe : describe.skip;
const OWNER = '00000000-0000-0000-0000-00000000aa01';
const FIN = '00000000-0000-0000-0000-00000000aa03';
let sb: ReturnType<typeof pgSupabase>;
let ip = 10;
const call = async (path: string, init: { method?: string; body?: any; headers?: Record<string, string>; ip?: string } = {}) => {
  const res = await handler(new Request(`http://localhost/api/${path}`, { method: init.method ?? (init.body ? 'POST' : 'GET'), headers: { 'content-type': 'application/json', ...(init.headers ?? {}) }, body: init.body ? JSON.stringify(init.body) : undefined }), { ip: init.ip ?? `10.0.0.${ip}` } as any);
  return { status: res.status, json: await res.json() as any, headers: res.headers };
};
const asUser = async (uid: string, sql: string, params: any[] = []) => {
  const c = await sb.pool.connect();
  try { await c.query('begin'); await c.query(`select set_config('request.jwt.claim.sub', $1, true)`, [uid]); const r = await c.query(sql, params); await c.query('commit'); return r; }
  catch (e) { await c.query('rollback'); throw e; } finally { c.release(); }
};

d('jornada completa do cliente', () => {
  let cfg: any; let token = ''; let carro = ''; let voyage = ''; let vw = '';
  beforeAll(async () => {
    sb = pgSupabase(URL_DB!); __setDb(sb);
    await sb.pool.query(`insert into auth.users(id,email) values ($1,'o@t'),($2,'f@t') on conflict do nothing`, [OWNER, FIN]);
    await sb.pool.query(`insert into public.tenant_members(tenant_id,user_id,role) select id,$1,'owner' from public.tenants where slug='rastrek-oeste' on conflict do nothing`, [OWNER]);
    await sb.pool.query(`insert into public.tenant_members(tenant_id,user_id,role) select id,$1,'financial' from public.tenants where slug='rastrek-oeste' on conflict do nothing`, [FIN]);
    await sb.pool.query(`update public.tenant_settings set whatsapp='77999990000', pix_key='12345678000195', pix_key_type='cnpj', pix_beneficiary='Rastrek Oeste', pix_city='Ibotirama'`);
  });
  afterAll(async () => { await sb?.pool.end(); });

  it('pré-lançamento: categorias sem preço e XGS ficam fora do público e de novas propostas', async () => {
    const r = await call('config');
    expect(r.json.categories.map((c: any) => c.slug)).toEqual(['moto', 'carro', 'caminhonete-suv', 'caminhao']);
    expect(r.json.partners).toEqual([]);
    expect(JSON.stringify(r.json)).not.toMatch(/XGS|xgs/);
    // "a partir de" só com preços convencionais (XGS 24m moto = 34,90 não aparece); 24m menor que 12m
    const moto = r.json.categories.find((c: any) => c.slug === 'moto').id;
    const f = r.json.fromPrices.find((x: any) => x.category_id === moto && x.tier === 'essencial');
    expect([f.monthly, f.conventional_by_term]).toEqual([3790, { 12: 4490, 24: 3790 }]);
    // cadastros preservados no banco
    const kept = await sb.pool.query(`select count(*)::int n from vehicle_categories c join tenants t on t.id=c.tenant_id where t.slug='rastrek-oeste' and not c.active`);
    expect(kept.rows[0].n).toBe(5);
    const trator = (await sb.pool.query(`select c.id from vehicle_categories c join tenants t on t.id=c.tenant_id where t.slug='rastrek-oeste' and c.slug='trator'`)).rows[0].id;
    const base = { customer_type: 'pf', contact_name: 'Teste Pré', whatsapp: '77999990101', city: 'Ibotirama', consent: true, elapsed_ms: 9000, term: 12 };
    expect((await call('quotes', { body: { ...base, partner_link: 'none', items: [{ category_id: trator, quantity: 1 }] }, ip: '10.9.0.1' })).status).toBe(422);
    expect((await call('quotes', { body: { ...base, partner_link: 'xgs', items: [{ category_id: moto, quantity: 1 }] }, ip: '10.9.0.2' })).status).toBe(422);
    // reativação pelo painel (mesmo efeito do admin): o restante da jornada exercita XGS e categorias sob consulta
    await sb.pool.query(`update partners set active=true where slug='xgs'; update vehicle_categories set active=true where slug in ('trator','maquina-agricola','embarcacao','jet-ski','tag')`);
  });

  it('config pública não expõe custos nem preços de parceiros', async () => {
    const r = await call('config');
    expect(r.status).toBe(200);
    // cache do CDN separado por empresa (x-tenant), evitando servir dados de outro tenant
    expect(r.headers.get('netlify-vary')).toContain('header=x-tenant');
    // prazos por modalidade e faixas de frota chegam ao site
    expect(r.json.rules.conventional_terms).toEqual([12, 24]);
    expect(r.json.volumeOffers).toBeUndefined(); // tabela de frota não é pública
    cfg = r.json;
    const s = JSON.stringify(cfg);
    expect(s).not.toMatch(/price_cents|equipment_cents|op_monthly|min_margin|pix_key/);
    carro = cfg.categories.find((c: any) => c.slug === 'carro').id;
    vw = cfg.brands.find((b: any) => b.name === 'Volkswagen').id;
    voyage = cfg.models.find((m: any) => m.name === 'Voyage' && m.category_id === carro).id;
    expect(cfg.partners.find((p: any) => p.slug === 'xgs').offers.map((o: any) => o.name)).toContain('310 Mega');
  });

  it('antispam: honeypot e validação', async () => {
    expect((await call('quotes', { body: { website: 'x' } })).status).toBe(400);
    const r = await call('quotes', { body: { customer_type: 'pf', contact_name: 'A', whatsapp: '1', city: '', items: [], consent: false } });
    expect(r.status).toBe(422);
  });

  it('gera orçamento XGS com código e link seguro', async () => {
    const xgs = cfg.partners.find((p: any) => p.slug === 'xgs');
    const r = await call('quotes', { body: { customer_type: 'pf', contact_name: 'Maria da Silva', whatsapp: '(77) 98888-1234', city: 'Ibotirama', partner_link: 'xgs',
      partner_offer_id: xgs.offers[1].id, term: 24, consent: true, ref: 'junior', items: [{ category_id: carro, brand_id: vw, model_id: voyage, year: 2020, quantity: 1 }] } });
    expect(r.status).toBe(200);
    expect(r.json.code).toMatch(/^RO-\d{4}-[A-Z2-9]{5}$/);
    token = r.json.token;
    const p = await call(`proposal/${token}`);
    expect(p.status).toBe(200);
    expect(p.json.pricing.tiers.essencial.monthly).toBe(3990);
    expect(p.json.pricing.tiers.premium.monthly).toBe(6490);
    expect(p.json.pricing.tiers.premium.monthlySavings).toBe(300); // convencional 24m (67,90) − XGS 24m (64,90);
    expect(p.json.items[0].model_name).toBe('Voyage');
    expect(p.json.quote.stage).toBe('proposal');
    expect(p.json.sensitive).toBeNull();
    expect(JSON.stringify(p.json)).not.toMatch(/internal|margin|payback|77988881234/);
    const q = await sb.pool.query(`select ref_code, consent_at, token_hash from quotes where code=$1`, [r.json.code]);
    expect(q.rows[0].ref_code).toBe('junior');
    expect(q.rows[0].token_hash).not.toContain(token);
  });

  it('somente rastrekoeste@gmail.com, com e-mail confirmado, vira proprietário automaticamente', async () => {
    const r = await sb.pool.query(`select user_id, role from tenant_members m join tenants t on t.id = m.tenant_id where t.slug = 'rastrek-oeste' order by role`);
    expect(r.rows.find((x: any) => x.user_id === OWNER)?.role).toBe('owner');
    expect(r.rows.find((x: any) => x.user_id === FIN)?.role).toBe('financial');
    expect((await sb.pool.query(`select 1 from platform_admins where user_id = any($1)`, [[OWNER, FIN]])).rowCount).toBe(0);
    const OUTRO = '00000000-0000-0000-0000-00000000aa05'; const DONO = '00000000-0000-0000-0000-00000000aa06';
    await sb.pool.query(`insert into auth.users(id,email,email_confirmed_at) values ($1,'qualquer@t',now()) on conflict do nothing`, [OUTRO]);
    expect((await sb.pool.query(`select 1 from tenant_members where user_id = $1`, [OUTRO])).rowCount).toBe(0);
    await sb.pool.query(`insert into auth.users(id,email) values ($1,'rastrekoeste@gmail.com') on conflict do nothing`, [DONO]);
    expect((await sb.pool.query(`select 1 from tenant_members where user_id = $1`, [DONO])).rowCount).toBe(0); // convite ainda não aceito
    await sb.pool.query(`update auth.users set email_confirmed_at = now() where id = $1`, [DONO]);
    expect((await sb.pool.query(`select role from tenant_members where user_id = $1`, [DONO])).rows[0]?.role).toBe('owner');
    expect((await sb.pool.query(`select 1 from platform_admins where user_id = $1`, [DONO])).rowCount).toBe(1);
    expect((await sb.pool.query(`select owner_pending from bootstrap_state`)).rows[0].owner_pending).toBe(false);
  });

  it('Marte Track/combo desativados não geram novas propostas', async () => {
    for (const partner_link of ['marte', 'combo']) {
      const r = await call('quotes', { body: { customer_type: 'pf', contact_name: 'Teste Parceria', whatsapp: '(77) 98888-4321', city: 'Ibotirama', partner_link,
        term: 24, consent: true, items: [{ category_id: carro, quantity: 1 }], website: '', elapsed_ms: 9000 } });
      expect(r.status).toBe(422);
    }
    expect(cfg.partners.map((p: any) => p.slug)).toEqual(['xgs']);
  });

  it('link inválido não é enumerável', async () => {
    expect((await call('proposal/abc')).status).toBe(404);
    expect((await call(`proposal/${'A'.repeat(43)}`)).status).toBe(404);
  });

  it('modo demonstração bloqueia contratação e pagamento no servidor', async () => {
    delete process.env.BLOCK_CONTRACTING;
    try {
      for (const action of ['request_contract', 'accept_contract', 'proof_upload_url', 'proof_confirm']) {
        const r = await call(`proposal/${token}`, { body: { action, tier: 'premium' } });
        expect(r.status).toBe(403);
      }
      expect((await call(`proposal/${token}`)).json.quote.stage).toBe('proposal');
    } finally { process.env.BLOCK_CONTRACTING = 'false'; }
  });

  it('desconto XGS exige validação manual do vínculo', async () => {
    const r = await call(`proposal/${token}`, { body: { action: 'request_contract', tier: 'premium' } });
    expect(r.json.pending).toBe(true);
    const p = await call(`proposal/${token}`);
    expect(p.json.quote.stage).toBe('partner_pending');
    expect((await call(`proposal/${token}`, { body: { action: 'request_contract', tier: 'premium' } })).status).toBe(409);
    const v = await sb.pool.query(`select id from partner_validations where status='pending' order by created_at desc limit 1`);
    await asUser(OWNER, `select public.staff_decide_partner_validation($1, true, 'Conferido no sistema XGS')`, [v.rows[0].id]);
    expect((await call(`proposal/${token}`)).json.quote.stage).toBe('contract_data');
  });

  it('dados do contrato exigem verificação de identidade e validações', async () => {
    const vehicles = async () => { const p = await call(`proposal/${token}`); return p.json.items.map((i: any) => ({ quote_item_id: i.id, plate: 'ABC1D23', year: '2020', color: 'Prata' })); };
    const person = { name: 'Maria da Silva', document: '52998224725', email: 'maria@exemplo.com', phone: '77988881234', address_zip: '47520000', address_street: 'Rua A', address_number: '10', address_district: 'Centro', address_city: 'Ibotirama', address_state: 'BA' };
    expect((await call(`proposal/${token}`, { body: { action: 'submit_contract_data', person, vehicles: await vehicles() } })).status).toBe(403);
    expect((await call(`proposal/${token}`, { body: { action: 'submit_contract_data', verify: '0000', person, vehicles: await vehicles() } })).status).toBe(403);
    expect((await call(`proposal/${token}`, { body: { action: 'submit_contract_data', verify: '1234', person: { ...person, document: '11111111111' }, vehicles: await vehicles() } })).status).toBe(422);
    expect((await call(`proposal/${token}`, { body: { action: 'submit_contract_data', verify: '1234', person, vehicles: await vehicles() } })).status).toBe(422); // sem dia de vencimento
    const ok = await call(`proposal/${token}`, { body: { action: 'submit_contract_data', verify: '1234', due_day: 10, person, vehicles: await vehicles() } });
    expect(ok.status).toBe(200);
    expect(ok.json.ready).toBe(false); // sem modelo contratual aprovado
    expect((await call(`proposal/${token}`)).json.quote.stage).toBe('awaiting_template');
  });

  it('contratação liberada após aprovação do modelo; aceite com hash', async () => {
    // Modelo oficial: aprovação bloqueada enquanto houver marcações de revisão
    const t = await sb.pool.query(`select id from contract_templates where name like 'Contrato oficial Rastrek%'`);
    await expect(asUser(OWNER, `select public.staff_approve_template($1)`, [t.rows[0].id])).rejects.toThrow();
    // Simula a revisão concluída pelo proprietário (remove as marcações) e aprova
    await sb.pool.query(`update contract_templates set body = regexp_replace(body, '\\n\\[PENDENTE – REVISÃO:[^\\]]*\\]', '', 'g') where id = $1`, [t.rows[0].id]);
    await asUser(OWNER, `select public.staff_approve_template($1)`, [t.rows[0].id]);
    const p = await call(`proposal/${token}`, { headers: { 'x-verify': '1234' } });
    expect(p.json.quote.stage).toBe('contract_accept');
    const c = p.json.sensitive.contract;
    expect(c.rendered_body).toContain('Maria da Silva');
    expect(c.rendered_body).toContain('ABC1D23');
    expect(c.rendered_body).toContain('R$');
    expect(c.rendered_body).toContain('Placa: ABC1D23');
    expect(c.rendered_body).toContain('Data Vencimento: Todo dia 10');
    expect(c.rendered_body).toContain('CPF: 529.982.247-25');
    expect(c.rendered_body).toContain('Pessoa: Física');
    expect(c.rendered_body).not.toMatch(/\{(nome|bens|documento|valorAdesao|dataVencimento)\}/);
    expect((await call(`proposal/${token}`, { body: { action: 'accept_contract', verify: '1234', agree: true, name: 'Maria da Silva', document: '52998224725', sha256: 'x' } })).status).toBe(409);
    expect((await call(`proposal/${token}`, { body: { action: 'accept_contract', verify: '1234', agree: true, name: 'Maria da Silva', document: '11144477735', sha256: c.body_sha256 } })).status).toBe(422);
    const ok = await call(`proposal/${token}`, { body: { action: 'accept_contract', verify: '1234', agree: true, name: 'Maria da Silva', document: '52998224725', sha256: c.body_sha256 } });
    expect(ok.status).toBe(200);
    const pay = await sb.pool.query(`select amount_cents, txid from payments where kind='adhesion' order by created_at desc limit 1`);
    expect(Number(pay.rows[0].amount_cents)).toBe(15990);
    const ev = await sb.pool.query(`select evidence from contracts where status='accepted' limit 1`);
    expect(ev.rows[0].evidence.body_sha256).toBe(c.body_sha256);
  });

  it('comprovante PIX: tipo validado, duplicidade evitada e aprovação manual', async () => {
    expect((await call(`proposal/${token}`, { body: { action: 'proof_upload_url', verify: '1234', mime: 'image/gif', size: 100 } })).status).toBe(422);
    const u = await call(`proposal/${token}`, { body: { action: 'proof_upload_url', verify: '1234', mime: 'image/png', size: 100 } });
    expect(u.status).toBe(200);
    // arquivo falso (não é PNG) → rejeitado
    sb.files.set(u.json.path, Buffer.from('nao sou png'));
    expect((await call(`proposal/${token}`, { body: { action: 'proof_confirm', verify: '1234', path: u.json.path } })).status).toBe(422);
    const u2 = await call(`proposal/${token}`, { body: { action: 'proof_upload_url', verify: '1234', mime: 'image/png', size: 100 } });
    sb.files.set(u2.json.path, Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.from('conteudo')]));
    expect((await call(`proposal/${token}`, { body: { action: 'proof_confirm', verify: '1234', path: u2.json.path } })).status).toBe(200);
    expect((await call(`proposal/${token}`)).json.quote.stage).toBe('payment_review');
    expect((await call(`proposal/${token}`, { body: { action: 'proof_upload_url', verify: '1234', mime: 'image/png', size: 100 } })).status).toBe(409);
    const pay = await sb.pool.query(`select id from payments where kind='adhesion' and status='proof_received' limit 1`);
    await expect(asUser(FIN, `select public.staff_review_payment($1,'approved',false,null)`, [pay.rows[0].id])).rejects.toThrow(/Confirme/);
    await asUser(FIN, `select public.staff_review_payment($1,'approved',true,'Extrato conferido')`, [pay.rows[0].id]);
    expect((await call(`proposal/${token}`)).json.quote.stage).toBe('installation');
  });

  it('tentativas erradas de verificação são limitadas (GET e POST)', async () => {
    let last = 0;
    for (let i = 0; i < 9; i++) last = (await call(`proposal/${token}`, { headers: { 'x-verify': String(1000 + i) } })).status;
    expect(last).toBe(429);
    expect((await call(`proposal/${token}`, { body: { action: 'verify', verify: '9999' } })).status).toBe(429);
  });

  it('categoria sem custo confirmado vai para orçamento personalizado', async () => {
    const trator = cfg.categories.find((c: any) => c.slug === 'trator').id;
    const r = await call('quotes', { body: { customer_type: 'pj', contact_name: 'João Souza', company_name: 'Fazenda X', whatsapp: '77977776666', city: 'Ibotirama', term: 12, consent: true, items: [{ category_id: trator, quantity: 2 }] } });
    const p = await call(`proposal/${r.json.token}`);
    expect(p.json.quote.stage).toBe('custom');
    expect((await call(`proposal/${r.json.token}`, { body: { action: 'request_contract', tier: 'essencial' } })).status).toBe(409);
  });

  it('link expirado retorna 410', async () => {
    const r = await call('quotes', { body: { customer_type: 'pf', contact_name: 'Teste Expira', whatsapp: '77966665555', city: 'Ibotirama', term: 12, consent: true, items: [{ category_id: carro, quantity: 1 }] } });
    await sb.pool.query(`update quotes set link_expires_at = now() - interval '1 day' where code = $1`, [r.json.code]);
    expect((await call(`proposal/${r.json.token}`)).status).toBe(410);
  });

  it('rate limit por IP na geração de orçamentos', async () => {
    let last = 0;
    for (let i = 0; i < 14; i++) last = (await call('quotes', { ip: '9.9.9.9', body: { customer_type: 'pf', contact_name: 'Spam Teste', whatsapp: `7795555${String(1000 + i)}`, city: 'X', term: 12, consent: true, items: [{ category_id: carro, quantity: 1 }] } })).status;
    expect(last).toBe(429);
  });
});
