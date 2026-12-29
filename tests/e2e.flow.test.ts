// Integração ponta a ponta do backend sobre Postgres real (migrações + RLS + triggers).
// Executar: E2E_DATABASE_URL=postgres://... npx vitest run tests/e2e.flow.test.ts
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { pgSupabase } from './helpers/pgSupabase';
import { __setDb } from '../netlify/functions/_lib/core';
import handler from '../netlify/functions/api';
import { deliverOutbox } from '../netlify/functions/_lib/email';
import { adminContractPreview, staffAction, quoteContractPreview } from '../netlify/functions/_lib/quotes';
import { createHash } from 'node:crypto';
import { canonicalJson } from '../src/shared/contract';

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
    // Jornadas anteriores (vencimento escolhido no boleto) sem a diferença de preço do boleto; o teste de formas de pagamento a restaura.
    await sb.pool.query(`update public.tenant_settings set payment_settings = jsonb_set(payment_settings, '{rules}', '[]')`);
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
    expect((await call('quotes', { body: { ...base, partner_link: 'none', items: [{ category_id: trator, quantity: 1, year: 2015 }] }, ip: '10.9.0.1' })).status).toBe(422);
    expect((await call('quotes', { body: { ...base, partner_link: 'xgs', items: [{ category_id: moto, quantity: 1, year: 2015 }] }, ip: '10.9.0.2' })).status).toBe(422);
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

  it('ano do veículo: obrigatório no simulador e acréscimo de +R$ 10 (até 2 anos) e +R$ 5 (3 a 5 anos) nos dois planos', async () => {
    const y = new Date().getFullYear();
    const body = (items: any[], tel: string) => ({ customer_type: 'pf', contact_name: 'Teste Ano', whatsapp: tel, city: 'Ibotirama', partner_link: 'none', term: 24, consent: true, items });
    const no = await call('quotes', { body: body([{ category_id: carro, quantity: 1 }], '(77) 98111-0001'), ip: '10.9.1.1' });
    expect(no.status).toBe(422); expect(no.json.error).toMatch(/ano de cada veículo/);
    const mk = async (year: number, tel: string, ip: string) => { const r = await call('quotes', { body: body([{ category_id: carro, quantity: 1, year }], tel), ip }); expect(r.status).toBe(200); return (await call(`proposal/${r.json.token}`)).json.pricing.tiers; };
    const [novo, medio, velho] = [await mk(y - 1, '(77) 98111-0002', '10.9.1.2'), await mk(y - 4, '(77) 98111-0003', '10.9.1.3'), await mk(y - 8, '(77) 98111-0004', '10.9.1.4')];
    for (const t of ['essencial', 'premium'] as const) {
      expect(novo[t].monthly - velho[t].monthly).toBe(1000);
      expect(medio[t].monthly - velho[t].monthly).toBe(500);
      expect(novo[t].adhesion).toBe(velho[t].adhesion);
      expect(novo[t].lines[0].ageSurcharge).toBeUndefined(); // composição só no painel
    }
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
        term: 24, consent: true, items: [{ category_id: carro, quantity: 1, year: 2015 }], website: '', elapsed_ms: 9000 } });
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
    const person = { name: 'Maria da Silva', birth_date: '1985-04-12', gender: 'feminino', document: '52998224725', email: 'maria@exemplo.com', phone: '77988881234', address_zip: '47520000', address_street: 'Rua A', address_number: '10', address_district: 'Centro', address_city: 'Ibotirama', address_state: 'BA' };
    expect((await call(`proposal/${token}`, { body: { action: 'submit_contract_data', person, vehicles: await vehicles() } })).status).toBe(403);
    expect((await call(`proposal/${token}`, { body: { action: 'submit_contract_data', verify: '0000', person, vehicles: await vehicles() } })).status).toBe(403);
    expect((await call(`proposal/${token}`, { body: { action: 'submit_contract_data', verify: '1234', person: { ...person, document: '11111111111' }, vehicles: await vehicles() } })).status).toBe(422);
    expect((await call(`proposal/${token}`, { body: { action: 'submit_contract_data', verify: '1234', person, vehicles: await vehicles() } })).status).toBe(422); // sem dia de vencimento
    const ok = await call(`proposal/${token}`, { body: { action: 'submit_contract_data', verify: '1234', due_day: 10, payment_method: 'pix', person, vehicles: await vehicles() } });
    expect(ok.status).toBe(200);
    expect(ok.json.ready).toBe(false); // sem modelo contratual aprovado
    expect((await call(`proposal/${token}`)).json.quote.stage).toBe('awaiting_template');
  });

  it('contratação liberada após aprovação do modelo; aceite com hash', async () => {
    // Modelo oficial: aprovação bloqueada enquanto houver marcações de revisão
    const t = await sb.pool.query(`select id from contract_templates where name like 'Contrato oficial Rastrek%'`);
    await expect(asUser(OWNER, `select public.staff_approve_template($1, 'Advogada Ficticia', 'OAB-BA 00000', current_date, true)`, [t.rows[0].id])).rejects.toThrow();
    // Simula a revisão concluída pelo proprietário (remove as marcações) e aprova
    await sb.pool.query(`update contract_templates set body = regexp_replace(body, '\\n\\[PENDENTE – REVISÃO:[^\\]]*\\]', '', 'g') where id = $1`, [t.rows[0].id]);
    await asUser(OWNER, `select public.staff_approve_template($1, 'Advogada Ficticia', 'OAB-BA 00000', current_date, true)`, [t.rows[0].id]);
    const p = await call(`proposal/${token}`, { headers: { 'x-verify': '1234' } });
    expect(p.json.quote.stage).toBe('contract_accept');
    const c = p.json.sensitive.contract;
    expect(c.rendered_body).toContain('Maria da Silva');
    expect(c.rendered_body).toContain('ABC1D23');
    expect(c.rendered_body).toContain('R$');
    expect(c.rendered_body).toContain('Placa: ABC1D23');
    expect(c.rendered_body).toContain('Data Vencimento: Mensal, no mesmo dia da ativação de cada veículo');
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
    const r = await call('quotes', { body: { customer_type: 'pj', contact_name: 'João Souza', company_name: 'Fazenda X', whatsapp: '77977776666', city: 'Ibotirama', term: 12, consent: true, items: [{ category_id: trator, quantity: 2, year: 2015 }] } });
    const p = await call(`proposal/${r.json.token}`);
    expect(p.json.quote.stage).toBe('custom');
    expect((await call(`proposal/${r.json.token}`, { body: { action: 'request_contract', tier: 'essencial' } })).status).toBe(409);
  });

  it('link expirado retorna 410', async () => {
    const r = await call('quotes', { body: { customer_type: 'pf', contact_name: 'Teste Expira', whatsapp: '77966665555', city: 'Ibotirama', term: 12, consent: true, items: [{ category_id: carro, quantity: 1, year: 2015 }] } });
    await sb.pool.query(`update quotes set link_expires_at = now() - interval '1 day' where code = $1`, [r.json.code]);
    expect((await call(`proposal/${r.json.token}`)).status).toBe(410);
  });

  it('jornada sem veículos no cadastro: ficha individual após o pagamento, instalação parcial e cobranças no dia 30', async () => {
    const r = await call('quotes', { body: { customer_type: 'pf', contact_name: 'Ana Ficticia', whatsapp: '77911112222', city: 'Ibotirama', term: 12, consent: true, items: [{ category_id: carro, quantity: 2, year: 2015 }] } });
    const tk = r.json.token; const V = '2222';
    expect((await call(`proposal/${tk}`, { body: { action: "request_contract", tier: "essencial" } })).status).toBe(200);
    const person = { name: 'Ana Ficticia', birth_date: '1990-01-20', document: '11144477735', email: 'ana@exemplo.com', phone: '77911112222', address_zip: '47520000', address_street: 'Rua B', address_number: '20', address_district: 'Centro', address_city: 'Ibotirama', address_state: 'BA' };
    expect((await call(`proposal/${tk}`, { body: { action: 'submit_contract_data', verify: V, person_type: 'pf', due_day: 28, payment_method: 'boleto', person } })).status).toBe(422); // 28 não é dia permitido
    expect((await call(`proposal/${tk}`, { body: { action: 'submit_contract_data', verify: V, person_type: 'pf', due_day: 30, payment_method: 'boleto', person: { ...person, birth_date: '2015-01-01' } } })).status).toBe(422); // menor de idade
    expect((await call(`proposal/${tk}`, { body: { action: 'submit_contract_data', verify: V, person_type: 'pf', due_day: 30, payment_method: 'boleto', person } })).status).toBe(200);
    const qid = (await sb.pool.query(`select id from quotes where code=$1`, [r.json.code])).rows[0].id;
    expect((await sb.pool.query(`select count(*)::int n from vehicles where quote_id=$1 and status='pending_data'`, [qid])).rows[0].n).toBe(2);
    // veículos só depois do pagamento
    const vids = (await sb.pool.query(`select id from vehicles where quote_id=$1 order by created_at, id`, [qid])).rows.map((x: any) => x.id);
    expect((await call(`proposal/${tk}`, { body: { action: 'submit_vehicle', verify: V, vehicle_id: vids[0], vehicle: { plate: 'ABC1D23' } } })).status).toBe(409);
    const c = (await call(`proposal/${tk}`, { headers: { 'x-verify': V } })).json.sensitive.contract;
    expect((await call(`proposal/${tk}`, { body: { action: 'accept_contract', verify: V, agree: true, name: 'Ana Ficticia', document: '11144477735', sha256: c.body_sha256 } })).status).toBe(200);
    const u = await call(`proposal/${tk}`, { body: { action: 'proof_upload_url', verify: V, mime: 'application/pdf', size: 1000 } });
    sb.files.set(u.json.path, Buffer.from('%PDF-1.4 comprovante ficticio ana'));
    expect((await call(`proposal/${tk}`, { body: { action: 'proof_confirm', verify: V, path: u.json.path } })).status).toBe(200);
    const pay = (await sb.pool.query(`select id from payments where quote_id=$1 and kind='adhesion'`, [qid])).rows[0].id;
    await asUser(FIN, `select public.staff_review_payment($1,'approved',true,'Extrato conferido')`, [pay]);
    // e-mail ao cliente entra na fila (envio real só com provedor configurado)
    expect((await sb.pool.query(`select count(*)::int n from email_outbox where quote_id=$1 and to_email='ana@exemplo.com' and subject like 'Pagamento confirmado%'`, [qid])).rows[0].n).toBe(1);
    // ficha do veículo: validações, duplicidade e documentos privados
    const sv = (id: string, vehicle: any) => call(`proposal/${tk}`, { body: { action: 'submit_vehicle', verify: V, vehicle_id: id, vehicle } });
    const base = { brand_name: 'Volkswagen', model_name: 'Voyage', year: 2020, color: 'Prata' };
    expect((await sv(vids[0], base)).status).toBe(422); // sem placa e sem justificativa
    expect((await sv(vids[0], { ...base, plate: 'rtk4e56', nickname: 'Carro da Ana' })).status).toBe(200);
    expect((await sv(vids[1], { ...base, plate: 'RTK4E56' })).status).toBe(409); // placa duplicada
    expect((await sv(vids[1], { ...base, plate_missing_reason: 'Veículo 0 km, placa em emissão', chassis: '123' })).status).toBe(422); // chassi inválido
    const ok2 = await sv(vids[1], { ...base, plate_missing_reason: 'Veículo 0 km, placa em emissão', chassis: '9BWZZZ377VT004251' });
    expect([ok2.status, ok2.json.pending]).toEqual([200, 0]);
    expect((await call(`proposal/${tk}`, { body: { action: 'vehicle_doc_upload_url', verify: V, vehicle_id: vids[0], kind: 'crlv', mime: 'application/pdf', size: 11 * 1024 * 1024 } })).status).toBe(422);
    const du = await call(`proposal/${tk}`, { body: { action: 'vehicle_doc_upload_url', verify: V, vehicle_id: vids[0], kind: 'crlv', mime: 'application/pdf', size: 2000 } });
    sb.files.set(du.json.path, Buffer.from('%PDF-1.4 crlv ficticio'));
    expect((await call(`proposal/${tk}`, { body: { action: 'vehicle_doc_confirm', verify: V, vehicle_id: vids[0], kind: 'crlv', path: du.json.path } })).status).toBe(200);
    expect((await sb.pool.query(`select doc_paths->>'crlv' p from vehicles where id=$1`, [vids[0]])).rows[0].p).toBe(du.json.path);
    // instalação parcial (veículo 1), depois conclusão com o veículo 2
    await asUser(OWNER, `select public.staff_install_vehicle($1, $2::jsonb)`, [vids[0], JSON.stringify({ imei: '358000000000101', iccid: '8955000000000000101', operator: 'Vivo', odometer_start: 12000 })]);
    expect((await sb.pool.query(`select status, odometer_start from vehicles where id=$1`, [vids[0]])).rows[0]).toEqual({ status: 'active', odometer_start: 12000 });
    await expect(asUser(OWNER, `select public.staff_install_vehicle($1, $2::jsonb)`, [vids[1], JSON.stringify({ imei: '358000000000101' })])).rejects.toThrow(); // IMEI repetido
    await asUser(OWNER, `select public.staff_complete_installation($1, $2::jsonb, 'ok')`, [qid, JSON.stringify([{ id: vids[1], imei: '358000000000102' }])]);
    const today = (await sb.pool.query(`select to_char(current_date,'YYYY-MM-DD') d`)).rows[0].d;
    const { billingSchedule } = await import('../src/shared/billing');
    const exp = billingSchedule(today, 30, 12, 4990);
    // Cobrança individual: cada veículo tem a própria 1ª mensalidade grátis e o próprio cronograma.
    for (const vid of vids) {
      const due = (await sb.pool.query(`select installment, to_char(due_date,'YYYY-MM-DD') d, amount_cents::int a, status from payments where vehicle_id=$1 and kind='monthly' order by installment`, [vid])).rows;
      expect(due.map((x: any) => [x.installment, x.d, x.a])).toEqual(exp.map((x) => [x.installment, x.due_date, x.amount]));
      expect(due[0].status).toBe('waived');
    }
    expect((await sb.pool.query(`select count(*)::int n from payments where quote_id=$1 and kind='monthly' and vehicle_id is null`, [qid])).rows[0].n).toBe(0);
    expect((await sb.pool.query(`select sum(monthly_cents)::int s from vehicles where quote_id=$1`, [qid])).rows[0].s).toBe(4990 * 2);
  });

  it('planos individuais: moto Essencial, carro Premium, SUV Premium e caminhão Essencial; troca de prazo preserva; contrato e cobrança por veículo', async () => {
    const id = (slug: string) => cfg.categories.find((c: any) => c.slug === slug).id;
    const r = await call('quotes', { body: { customer_type: 'pf', contact_name: 'Bia Ficticia', whatsapp: '77933334444', city: 'Ibotirama', term: 24, consent: true,
      items: [{ category_id: id('moto'), quantity: 1, year: 2015 }, { category_id: id('carro'), quantity: 1, year: 2015 }, { category_id: id('caminhonete-suv'), quantity: 1, year: 2015 }, { category_id: id('caminhao'), quantity: 1, year: 2015 }] } });
    expect(r.status).toBe(200);
    const tk = r.json.token; const V = '4444';
    const g0 = (await call(`proposal/${tk}`)).json;
    expect(Object.keys(g0.pricing.byTerm).sort()).toEqual(['12', '24']); // preços dos dois prazos para troca instantânea
    expect(JSON.stringify(g0.pricing)).not.toMatch(/internal|marginBp|unitCostUpfront|unitResult/);
    const sp = await call(`proposal/${tk}`, { body: { action: 'set_plan', term: 24, selection: { i0: 0, i1: 1, i2: 1, i3: 1, x: 5, i9: 3 } } });
    expect(sp.status).toBe(200);
    expect(sp.json.pricing.selection).toEqual({ i0: 0, i1: 1, i2: 1, i3: 0 });
    const L = (t: any, k: string) => t.lines.find((l: any) => l.key === k);
    const T = sp.json.pricing.tiers;
    const expMonthly = L(T.essencial, 'i0').unitMonthly + L(T.premium, 'i1').unitMonthly + L(T.premium, 'i2').unitMonthly + L(T.essencial, 'i3').unitMonthly;
    expect([T.mixed.monthly, T.mixed.premiumUnits, sp.json.plan]).toEqual([expMonthly, 2, 'mixed']);
    // troca para 12 meses mantém a escolha por veículo e recalcula
    const s12 = await call(`proposal/${tk}`, { body: { action: 'set_plan', term: 12 } });
    expect([s12.json.term, s12.json.pricing.selection]).toEqual([12, { i0: 0, i1: 1, i2: 1, i3: 0 }]);
    const T12 = s12.json.pricing.tiers;
    expect(T12.mixed.monthly).toBe(L(T12.essencial, 'i0').unitMonthly + L(T12.premium, 'i1').unitMonthly + L(T12.premium, 'i2').unitMonthly + L(T12.essencial, 'i3').unitMonthly);
    // contratação com a seleção e o prazo enviados: servidor recalcula e grava
    const rc = await call(`proposal/${tk}`, { body: { action: 'request_contract', term: 24, selection: { i0: 0, i1: 1, i2: 1, i3: 0 } } });
    expect(rc.status).toBe(200);
    const q = (await sb.pool.query(`select id, selected_tier, term_months, monthly_total_cents::int m, adhesion_total_cents::int a, plan_selection from quotes where code=$1`, [r.json.code])).rows[0];
    expect([q.selected_tier, q.term_months, q.m, q.plan_selection]).toEqual(['mixed', 24, expMonthly, { i0: 0, i1: 1, i2: 1, i3: 0 }]);
    const fin = (await sb.pool.query(`select snapshot->'result'->'tiers'->'mixed'->'internal'->>'status' st from quote_financials where quote_id=$1`, [q.id])).rows[0].st;
    expect(['healthy', 'approval']).toContain(fin);
    // alterar depois de solicitar o contrato é recusado
    expect((await call(`proposal/${tk}`, { body: { action: 'set_plan', term: 12 } })).status).toBe(409);
    const person = { name: 'Bia Ficticia', birth_date: '1988-03-02', document: '52998224725', email: 'bia@exemplo.com', phone: '77933334444', address_zip: '47520000', address_street: 'Rua C', address_number: '3', address_district: 'Centro', address_city: 'Ibotirama', address_state: 'BA' };
    const sd = await call(`proposal/${tk}`, { body: { action: 'submit_contract_data', verify: V, person_type: 'pf', due_day: 10, payment_method: 'boleto', person } });
    expect(sd.status).toBe(200);
    const vs = (await sb.pool.query(`select v.tier, v.monthly_cents::int m, c.slug from vehicles v join vehicle_categories c on c.id=v.category_id where v.quote_id=$1 order by c.slug`, [q.id])).rows;
    expect(vs.map((v: any) => `${v.slug}:${v.tier}`)).toEqual(['caminhao:essencial', 'caminhonete-suv:premium', 'carro:premium', 'moto:essencial']);
    expect(vs.reduce((s: number, v: any) => s + v.m, 0)).toBe(expMonthly);
    const ct = (await call(`proposal/${tk}`, { headers: { 'x-verify': V } })).json.sensitive.contract;
    expect(ct.rendered_body).toContain('Plano: Premium'); expect(ct.rendered_body).toContain('Plano: Essencial');
  });

  it('minuta v3: rascunho preservando versões, aprovação bloqueada e prévia PF/PJ, 12/24, planos mistos e frota de 300', async () => {
    const tid = (await sb.pool.query(`select id from tenants where slug='rastrek-oeste'`)).rows[0].id;
    const tv = (await sb.pool.query(`select version, status, body from contract_templates where tenant_id=$1 order by version`, [tid])).rows;
    expect(tv.map((t: any) => t.version)).toEqual(expect.arrayContaining([1, 2, 3]));
    const v3 = (await sb.pool.query(`select id, status from contract_templates where tenant_id=$1 and version=3`, [tid])).rows[0];
    expect(v3.status).toBe('draft');
    await expect(asUser(OWNER, `select public.staff_approve_template($1, 'Advogada Ficticia', 'OAB-BA 00000', current_date, true)`, [v3.id])).rejects.toThrow(/pendentes/);
    for (const person of ['pf', 'pj']) for (const term of [12, 24]) {
      const r = await adminContractPreview(tid, { template_id: v3.id, person, term, scenario: 'misto' });
      expect(r.required_missing).toEqual([]);
      expect(r.missing).toEqual([]);
      expect(r.text).not.toMatch(/\{[a-zA-Z]+\}/);
      expect(r.text).toContain(person === 'pf' ? 'Pessoa: Física' : 'Pessoa: Jurídica');
      expect(r.text).toContain(person === 'pf' ? 'CPF: 000.000.000-00' : 'CNPJ: 00.000.000/0000-00');
      expect(r.text).toContain(`O prazo inicial será de ${term} meses`);
      expect(r.text).toMatch(/Guincho até 100 km \(plano Premium\) para 2 veículo\(s\)/);
      expect(r.text).toContain('Plano: Premium'); expect(r.text).toContain('Plano: Essencial');
      const brl = (c: number) => (c / 100).toLocaleString('pt-BR', { minimumFractionDigits: 2 });
      expect(r.text).toContain(`Valor total mensal: R$ ${brl(r.totals.monthly)}`);
      expect(r.text).toContain(`Valor total da adesão: R$ ${brl(r.totals.adhesion)}`);
      expect(r.text).toContain(`Valor total do período contratado: R$ ${brl(r.totals.contractTotal)}`);
      expect(r.totals.contractTotal).toBe(r.totals.adhesion + r.totals.monthly * (term - 1));
      expect(r.text).toContain('Código de validação: DEMO-SEM-VALOR');
      expect(r.text).toContain('MINUTA NÃO APROVADA');
    }
    const t0 = Date.now();
    const f = await adminContractPreview(tid, { template_id: v3.id, person: 'pj', term: 24, scenario: 'frota300' });
    expect(Date.now() - t0).toBeLessThan(3000);
    expect([f.totals.vehicles, f.totals.premium]).toEqual([300, 140]);
    expect(f.text).toContain('Total de Rastreadores Instalados: 300 unidade(s).');
    expect((f.text.match(/^Placa: DEM/gm) ?? []).length).toBe(300);
    expect(f.required_missing).toEqual([]);
  });

  it('contrato v3 revisado: geração com metadados, aceite com evidências, validação pública e imutabilidade', async () => {
    const tid = (await sb.pool.query(`select id from tenants where slug='rastrek-oeste'`)).rows[0].id;
    // Simula a conclusão da revisão jurídica: nova versão sem as marcações, aprovada pelo proprietário com registro da revisão
    const body = (await sb.pool.query(`select body from contract_templates where tenant_id=$1 and version=3`, [tid])).rows[0].body
      .split('\n').filter((l: string) => !/PENDENTE DE REVIS|MINUTA NÃO APROVADA/.test(l)).join('\n');
    const ins = await asUser(OWNER, `insert into contract_templates(tenant_id, name, version, body, status) values ($1, 'Contrato v3 revisado (teste)', 4, $2, 'approved') returning id, status`, [tid, body]);
    expect(ins.rows[0].status).toBe('draft');
    await expect(asUser(OWNER, `update contract_templates set status='approved' where id=$1`, [ins.rows[0].id])).rejects.toThrow();
    await asUser(OWNER, `select public.staff_approve_template($1, 'Advogada Ficticia', 'OAB-BA 00000', current_date, true)`, [ins.rows[0].id]);
    // PJ, 24 meses, plano misto (moto Essencial + carro Premium)
    const cat = async (slug: string) => (await sb.pool.query(`select id from vehicle_categories where slug=$1 and tenant_id=$2`, [slug, tid])).rows[0].id;
    const r = await call('quotes', { body: { customer_type: 'pj', contact_name: 'Carla Ficticia', company_name: 'Transportes Ficticios', whatsapp: '77955556666', city: 'Ibotirama', term: 24, consent: true,
      items: [{ category_id: await cat('moto'), quantity: 1, year: 2015 }, { category_id: await cat('carro'), quantity: 2, year: 2015 }] } });
    const tk = r.json.token; const V = '6666';
    expect((await call(`proposal/${tk}`, { body: { action: 'request_contract', term: 24, selection: { i0: 0, i1: 1 } } })).status).toBe(200);
    const person = { name: 'Transportes Ficticios LTDA', trade_name: 'Transportes Ficticios', document: '11222333000181', responsible_name: 'Carla Ficticia', responsible_document: '52998224725',
      email: 'carla@exemplo.com', phone: '77955556666', address_zip: '47520000', address_street: 'Rua D', address_number: '4', address_district: 'Centro', address_city: 'Ibotirama', address_state: 'BA' };
    expect((await call(`proposal/${tk}`, { body: { action: 'submit_contract_data', verify: V, person_type: 'pj', due_day: 30, payment_method: 'boleto', person } })).status).toBe(200);
    const c = (await call(`proposal/${tk}`, { headers: { 'x-verify': V } })).json.sensitive.contract;
    expect(c.rendered_body).toContain(`Contrato nº ${r.json.code}`);
    expect(c.rendered_body).toContain('CNPJ: 11.222.333/0001-81');
    expect(c.rendered_body).toContain('O prazo inicial será de 24 meses');
    expect(c.rendered_body).toContain('Dia de vencimento: Todo dia 30 (nos meses sem esse dia, no último dia do mês)');
    expect(c.rendered_body).toMatch(/Guincho até 100 km \(plano Premium\) para 1 veículo\(s\)/);
    expect(c.rendered_body).toContain('Versão contratual: v4 — Contrato v3 revisado (teste)');
    expect(c.validation_code).toMatch(/^[A-Z0-9]{4}-[A-Z0-9]{4}-[A-Z0-9]{4}$/);
    expect(c.rendered_body).toContain(`Código de validação: ${c.validation_code}`);
    expect(c.rendered_body).not.toMatch(/\{[a-zA-Z]+\}|—\s*$/m);
    expect(createHash('sha256').update(c.rendered_body).digest('hex')).toBe(c.body_sha256);
    // antes do aceite: código consultável como pendente; reabrir não troca o código
    expect((await call(`validar?codigo=${c.validation_code}`)).json).toMatchObject({ found: true, status: 'awaiting_acceptance' });
    expect((await call(`proposal/${tk}`, { headers: { 'x-verify': V } })).json.sensitive.contract.validation_code).toBe(c.validation_code);
    // aceite: documento do responsável legal aceito; evidências com hash
    const ok = await call(`proposal/${tk}`, { body: { action: 'accept_contract', verify: V, agree: true, name: 'Carla Ficticia', document: '52998224725', sha256: c.body_sha256 } });
    expect(ok.status).toBe(200);
    const row = (await sb.pool.query(`select * from contracts where validation_code=$1`, [c.validation_code])).rows[0];
    expect(row.evidence).toMatchObject({ validation_code: c.validation_code, body_sha256: c.body_sha256, body_sha256_rechecked: true, signer: { document_matches: 'responsavel_legal' } });
    expect(row.evidence.identity_checks).toHaveLength(4);
    expect(createHash('sha256').update(canonicalJson(row.evidence)).digest('hex')).toBe(row.evidence_sha256);
    const v = (await call(`validar?codigo=${c.validation_code.toLowerCase()}`)).json;
    expect(v).toMatchObject({ found: true, status: 'accepted', body_sha256: c.body_sha256, signer_initials: 'C. F.', proposal: r.json.code });
    expect(JSON.stringify(v)).not.toMatch(/52998224725|Carla|carla@/);
    expect((await call('validar?codigo=AAAA-BBBB-CCCC')).json.found).toBe(false);
    expect((await call('validar?codigo=x')).status).toBe(422);
    // contrato aceito é imutável, inclusive para o backend
    await expect(sb.pool.query(`update contracts set rendered_body='x' where id=$1`, [row.id])).rejects.toThrow(/imutável/);
    await expect(sb.pool.query(`delete from contracts where id=$1`, [row.id])).rejects.toThrow();
    await expect(sb.pool.query(`delete from contract_templates where id=$1`, [ins.rows[0].id])).rejects.toThrow();
  });

  it('fluxo guiado do administrador: plano, contratação e cadastro sem código do cliente; aceite continua do cliente; empresa real nunca vira demonstração', async () => {
    const tid = (await sb.pool.query(`select id from tenants where slug='rastrek-oeste'`)).rows[0].id;
    const cat = async (slug: string) => (await sb.pool.query(`select id from vehicle_categories where slug=$1 and tenant_id=$2`, [slug, tid])).rows[0].id;
    const r = await call('quotes', { body: { customer_type: 'pf', contact_name: 'Davi Ficticio', whatsapp: '77944443333', city: 'Ibotirama', term: 12, consent: true,
      items: [{ category_id: await cat('carro'), quantity: 2, year: 2015 }, { category_id: await cat('moto'), quantity: 1, year: 2015 }] } });
    const qid = (await sb.pool.query(`select id from quotes where code=$1`, [r.json.code])).rows[0].id;
    const meta = { ip_hash: 'h', user_agent: 'teste' };
    // empresa real continua bloqueada mesmo se listada por engano como demonstração
    process.env.BLOCK_CONTRACTING = 'true'; process.env.DEMO_TENANTS = 'rastrek-oeste';
    await expect(staffAction(tid, qid, { action: 'request_contract', term: 12, selection: { i0: 1, i1: 0 } }, meta)).rejects.toThrow(/bloquead/);
    process.env.BLOCK_CONTRACTING = 'false'; delete process.env.DEMO_TENANTS;
    await expect(staffAction(tid, qid, { action: 'accept_contract', agree: true }, meta)).rejects.toThrow(/não permitida/);
    await expect(staffAction('00000000-0000-0000-0000-000000000000', qid, { action: 'set_plan' }, meta)).rejects.toThrow(/não encontrado/);
    expect((await staffAction(tid, qid, { action: 'set_plan', term: 24, selection: { i0: 1, i1: 0 } }, meta) as any).plan).toBe('mixed');
    await staffAction(tid, qid, { action: 'request_contract', term: 24, selection: { i0: 1, i1: 0 } }, meta);
    const person = { name: 'Davi Ficticio', birth_date: '1985-05-05', document: '52998224725', email: 'davi@exemplo.com', phone: '77944443333', address_zip: '47520000', address_street: 'Rua E', address_number: '5', address_district: 'Centro', address_city: 'Ibotirama', address_state: 'BA' };
    await staffAction(tid, qid, { action: 'submit_contract_data', person_type: 'pf', due_day: 5, payment_method: 'pix', person }, meta);
    const q = (await sb.pool.query(`select contract_status, term_months, selected_tier from quotes where id=$1`, [qid])).rows[0];
    expect([q.term_months, q.selected_tier]).toEqual([24, 'mixed']);
    expect(['awaiting_acceptance', 'awaiting_template']).toContain(q.contract_status);
    const pv = await quoteContractPreview(tid, qid);
    const text = pv.contract?.rendered_body ?? pv.preview!.text;
    expect(text).toContain('Davi Ficticio'); expect(text).toContain('Plano: Premium'); expect(text).toContain('Plano: Essencial');
    await expect(quoteContractPreview('00000000-0000-0000-0000-000000000000', qid)).rejects.toThrow();
  });

  it('cobrança individual: veículo ativado depois começa a pagar depois (instalação parcial sem prejuízo)', async () => {
    const qid = (await sb.pool.query(`select id from quotes where contact_name='Bia Ficticia'`)).rows[0].id;
    const tk2 = (await sb.pool.query(`select code from quotes where id=$1`, [qid])).rows[0].code;
    void tk2;
    // simula pagamento aprovado e contrato aceito diretamente no banco (fluxo já coberto nos testes anteriores)
    await sb.pool.query(`update quotes set payment_status='approved', contract_status='accepted', installation_status='to_schedule' where id=$1`, [qid]);
    await sb.pool.query(`insert into installations(tenant_id, quote_id, status) select tenant_id, id, 'scheduled' from quotes where id=$1 on conflict do nothing`, [qid]);
    const vids = (await sb.pool.query(`select id from vehicles where quote_id=$1 order by monthly_cents, id`, [qid])).rows.map((x: any) => x.id);
    for (const [i, v] of vids.entries()) await sb.pool.query(`update vehicles set plate=$2, status='pending_install' where id=$1`, [v, `RTK${i}B2${i}`]);
    // 1º veículo instalado há 45 dias; o 2º hoje
    await sb.pool.query(`update vehicles set installed_at = now() - interval '45 days' where id=$1`, [vids[0]]);
    await asUser(OWNER, `select public.staff_install_vehicle($1, $2::jsonb)`, [vids[0], JSON.stringify({ imei: '358000000000901' })]);
    await asUser(OWNER, `select public.staff_install_vehicle($1, $2::jsonb)`, [vids[1], JSON.stringify({ imei: '358000000000902' })]);
    const first = async (v: string) => (await sb.pool.query(`select to_char(min(due_date) filter (where installment=2),'YYYY-MM-DD') d, count(*)::int n, max(amount_cents)::int a from payments where vehicle_id=$1`, [v])).rows[0];
    const a = await first(vids[0]); const b = await first(vids[1]);
    expect(a.n).toBe(24); expect(b.n).toBe(24);
    expect(a.d < b.d).toBe(true); // quem ativou antes começa a pagar antes
    const { firstChargeDate } = await import('../src/shared/billing');
    const today = (await sb.pool.query(`select to_char(current_date,'YYYY-MM-DD') d`)).rows[0].d;
    expect(b.d).toBe(firstChargeDate(today, 10));
    // veículos não instalados não geram cobrança
    expect((await sb.pool.query(`select count(*)::int n from payments where vehicle_id = any($1::uuid[])`, [vids.slice(2)])).rows[0].n).toBe(0);
    // idempotente: reinstalar não duplica
    await asUser(OWNER, `select public.staff_install_vehicle($1, $2::jsonb)`, [vids[1], JSON.stringify({ imei: '358000000000902' })]);
    expect((await first(vids[1])).n).toBe(24);
  });

  it('formas de pagamento: adesão independente (cartão à vista, boleto, PIX) e mensalidades no cartão parcelado (limite, recusa, duplicidade, estorno) ou boleto; só na demonstração', async () => {
    const { runBilling, simulateBoletoPaid, refundCardPlan } = await import('../netlify/functions/_lib/billing');
    const { repasseSchedule } = await import('../src/shared/payments');
    await sb.pool.query(`update public.tenant_settings set payment_settings = jsonb_set(payment_settings, '{rules}', '[{"method":"boleto","category_id":null,"tier":null,"kind":"fixed","value":500}]')`);
    const tid = (await sb.pool.query(`select id from tenants where slug='rastrek-oeste'`)).rows[0].id;
    const cat = async (slug: string) => (await sb.pool.query(`select id from vehicle_categories where slug=$1 and tenant_id=$2`, [slug, tid])).rows[0].id;
    const Y = new Date().getFullYear();
    const person = (name: string, doc: string) => ({ name, birth_date: '1980-01-01', document: doc, email: 'pg@exemplo.com', phone: '77955556666', address_zip: '47520000', address_street: 'Rua F', address_number: '6', address_district: 'Centro', address_city: 'Ibotirama', address_state: 'BA' });
    const start = async (name: string, items: any[], term: number, selection: any) => {
      const r = await call('quotes', { body: { customer_type: 'pf', contact_name: name, whatsapp: '77955556666', city: 'Ibotirama', term, consent: true, items }, ip: `10.8.0.${name.length}` });
      expect(r.status).toBe(200);
      const rq = await call(`proposal/${r.json.token}`, { body: { action: 'request_contract', term, selection } }); expect([rq.status, rq.json.error]).toEqual([200, undefined]);
      return { tk: r.json.token as string, qid: (await sb.pool.query(`select id from quotes where code=$1`, [r.json.code])).rows[0].id as string };
    };
    const V = '6666'; const H = { 'x-verify': V };
    let n = 0; const act = (tk: string, body: any) => call(`proposal/${tk}`, { body: { verify: V, ...body }, ip: `10.7.${Math.floor(n / 50)}.${n++ % 50}` });
    const sign = async (tk: string, name: string, doc: string) => {
      const c = (await call(`proposal/${tk}`, { headers: H })).json.sensitive.contract;
      expect((await act(tk, { action: 'accept_contract', agree: true, name, document: doc, sha256: c.body_sha256 })).status).toBe(200);
    };
    let plateN = 0;
    const install = async (qid: string) => {
      const vids = (await sb.pool.query(`select id from vehicles where quote_id=$1 order by id`, [qid])).rows.map((x: any) => x.id);
      for (const v of vids) { plateN++; await sb.pool.query(`update vehicles set plate=$2, status='pending_install' where id=$1`, [v, `PGT${plateN}B${plateN}${plateN}`]);
        await asUser(OWNER, `select public.staff_install_vehicle($1, $2::jsonb)`, [v, JSON.stringify({ imei: `3580000077${String(plateN).padStart(5, '0')}` })]); }
      return vids;
    };
    const due = async (qid: string, inst: number) => (await sb.pool.query(`select to_char(min(due_date),'YYYY-MM-DD') d from payments where quote_id=$1 and installment=$2 and kind='monthly'`, [qid, inst])).rows[0].d as string;
    const plus = (d: string, n: number) => new Date(Date.parse(d + 'T12:00:00Z') + n * 86400000).toISOString().slice(0, 10);

    // ---------- Adesão no cartão à vista + mensalidades no cartão PARCELADO: carro novo (Premium) + moto (Essencial), 24 meses ----------
    const A = await start('Clara Cartao', [{ category_id: await cat('carro'), quantity: 1, year: Y }, { category_id: await cat('moto'), quantity: 1, year: 2015 }], 24, { i0: 1, i1: 0 });
    const g = (await call(`proposal/${A.tk}`, { headers: H })).json;
    const opt = Object.fromEntries(g.sensitive.payment.options.map((o: any) => [o.method, o]));
    expect(g.sensitive.payment.options.map((o: any) => o.method)).toEqual(['cartao', 'boleto', 'pix']);
    expect(g.sensitive.payment.adhesion_options.map((o: any) => o.label)).toEqual(['Cartão de crédito à vista', 'Boleto bancário', 'PIX']);
    expect(opt.boleto.monthly - opt.cartao.monthly).toBe(1000); // R$ 5,00 por veículo × 2
    expect([opt.pix.monthly, opt.boleto.adhesion]).toEqual([opt.cartao.monthly, opt.cartao.adhesion]);
    // empresa real (sem provedor): parcelado não confirmado com o banco
    expect([opt.cartao.plan.ok, opt.cartao.plan.reason, opt.cartao.plan.installments, opt.cartao.plan.total_cents]).toEqual([false, expect.stringMatching(/não confirmado/), 23, opt.cartao.monthly * 23]);
    expect(JSON.stringify(g.pricing)).not.toMatch(/ageSurcharge|paySurcharge/); // composição só no painel
    expect((await act(A.tk, { action: 'submit_contract_data', person_type: 'pf', due_day: 10, person: person('Clara Cartao', '52998224725') })).status).toBe(422); // sem forma
    expect((await act(A.tk, { action: 'submit_contract_data', person_type: 'pf', due_day: 10, payment_method: 'cheque', person: person('Clara Cartao', '52998224725') })).status).toBe(422);
    expect((await act(A.tk, { action: 'submit_contract_data', person_type: 'pf', payment_method: 'cartao', adhesion_method: 'cheque', person: person('Clara Cartao', '52998224725') })).status).toBe(422);
    expect((await act(A.tk, { action: 'submit_contract_data', person_type: 'pf', payment_method: 'cartao', adhesion_method: 'cartao', person: person('Clara Cartao', '52998224725') })).status).toBe(200);
    const qa = (await sb.pool.query(`select payment_method, adhesion_method, monthly_total_cents::int m, contract_data->'payment_terms' pt from quotes where id=$1`, [A.qid])).rows[0];
    expect([qa.payment_method, qa.adhesion_method, qa.m, qa.pt.method, qa.pt.adhesion_method, qa.pt.first_month_free, qa.pt.due_day]).toEqual(['cartao', 'cartao', opt.cartao.monthly, 'cartao', 'cartao', true, null]);
    expect(qa.pt.card_plan).toEqual({ installments: 23, installment_cents: qa.m, total_cents: qa.m * 23 });
    expect(qa.pt.text).toMatch(/23 parcelas iguais/); expect(qa.pt.text).toMatch(/Não há outras cobranças recorrentes/); expect(qa.pt.text).toMatch(/Cartão de crédito à vista/);
    const body = (await sb.pool.query(`select rendered_body b from contracts where quote_id=$1`, [A.qid])).rows[0]?.b ?? '';
    if (!/pagamento\.forma|formaPagamento/.test(body)) expect(body).toMatch(/Parcelamento no cartão: 23x/);
    await sign(A.tk, 'Clara Cartao', '52998224725');
    const ev = (await sb.pool.query(`select evidence->'payment_terms'->>'method' m, evidence->'payment_terms'->>'adhesion_method' a from contracts where quote_id=$1`, [A.qid])).rows[0];
    expect([ev.m, ev.a]).toEqual(['cartao', 'cartao']); // formas registradas na evidência do aceite
    const okCard = (last4: string, kind: 'ok' | 'decline' | 'nolimit' = 'ok') => ({ token: `demo_${kind}_${Math.random().toString(36).slice(2, 12)}x`, brand: 'visa', last4, exp_month: 12, exp_year: 2031, holder: 'CLARA CARTAO' });

    // empresa real: pagamento online e confirmação simulada bloqueados
    expect((await act(A.tk, { action: 'card_authorize', card: okCard('1111') })).status).toBe(403);
    expect((await act(A.tk, { action: 'card_plan_authorize', card: okCard('1111') })).status).toBe(403);
    const adh = (await sb.pool.query(`select id from payments where quote_id=$1 and kind='adhesion'`, [A.qid])).rows[0].id;
    await expect(sb.pool.query(`select public.gateway_confirm_payment($1, 'X', true)`, [adh])).rejects.toThrow(/demonstração/);
    await expect(sb.pool.query(`select public.gateway_confirm_payment($1, 'X', false)`, [adh])).rejects.toThrow(/não habilitado/);
    await expect(sb.pool.query(`update tenants set is_demo=true where slug='rastrek-oeste'`)).rejects.toThrow(/tenants_real_not_demo/);
    // ambiente de teste isolado: libera a demonstração para exercitar o fluxo (restaurado ao final)
    await sb.pool.query(`alter table tenants drop constraint tenants_real_not_demo; update tenants set is_demo=true where slug='rastrek-oeste'`);
    try {
      // número de cartão nunca é aceito pelo servidor
      expect((await act(A.tk, { action: 'card_authorize', card: { ...okCard('1111'), token: '4111111111111111' } })).status).toBe(422);
      // parcelado antes da adesão paga: recusado
      expect((await act(A.tk, { action: 'card_plan_authorize', card: okCard('1111') })).status).toBe(409);
      // recusa do emissor na adesão: não paga, tentativa registrada
      const d1 = await act(A.tk, { action: 'card_authorize', card: okCard('0002', 'decline') });
      expect([d1.status, d1.json.error]).toEqual([402, expect.stringMatching(/não autorizada/)]);
      expect((await call(`proposal/${A.tk}`)).json.quote.stage).toBe('payment');
      // adesão aprovada à vista: nenhuma assinatura recorrente; instalação aguarda a autorização do parcelado
      expect((await act(A.tk, { action: 'card_authorize', card: okCard('1111') })).status).toBe(200);
      const st = (await sb.pool.query(`select p.status, p.simulated, p.attempts, s.status ss, s.card_last4, s.card_token from payments p join payment_subscriptions s on s.quote_id=p.quote_id where p.id=$1`, [adh])).rows[0];
      expect([st.status, st.simulated, st.attempts, st.ss, st.card_last4]).toEqual(['approved', true, 2, 'pending', '1111']);
      expect(st.card_token).not.toMatch(/\d{12,}/);
      const q1 = (await sb.pool.query(`select installation_status, (select count(*)::int from installations where quote_id=$1) n from quotes where id=$1`, [A.qid])).rows[0];
      expect([q1.installation_status, q1.n]).toEqual(['not_released', 0]);
      const pi = (await call(`proposal/${A.tk}`, { headers: H })).json.sensitive.payment;
      expect([pi.needs_card_plan, pi.card_plan_offer.ok, pi.card_plan_offer.installments, pi.card_plan_offer.limit_cents, pi.provider.confirmed]).toEqual([true, true, 23, qa.m * 23, false]);
      // limite insuficiente e recusa: nada autorizado, cliente pode tentar outro cartão
      const l1 = await act(A.tk, { action: 'card_plan_authorize', card: okCard('9995', 'nolimit') });
      expect([l1.status, l1.json.error]).toEqual([402, expect.stringMatching(/Limite insuficiente.*boleto ou PIX/)]);
      expect((await act(A.tk, { action: 'card_plan_authorize', card: okCard('0002', 'decline') })).status).toBe(402);
      // mesmo cartão da adesão (token guardado no servidor): compra parcelada única, 23x, limite total comprometido
      const okp = await act(A.tk, { action: 'card_plan_authorize', use_saved: true });
      expect([okp.status, okp.json.error, okp.json.installments, okp.json.total_cents]).toEqual([200, undefined, 23, qa.m * 23]); expect([okp.status, okp.json.installments, okp.json.total_cents]).toEqual([200, 23, qa.m * 23]);
      expect((await act(A.tk, { action: 'card_plan_authorize', use_saved: true })).status).toBe(409); // sem duplicidade
      const plans = (await sb.pool.query(`select status, card_token from card_installment_plans where quote_id=$1 order by created_at`, [A.qid])).rows;
      expect(plans.map((x: any) => x.status)).toEqual(['insufficient_limit', 'declined', 'authorized']);
      expect(plans.filter((x: any) => x.card_token).length).toBe(1);
      await expect(sb.pool.query(`insert into card_installment_plans(tenant_id, quote_id, status, installments, installment_cents, total_cents, term_months, provider) select tenant_id, id, 'authorized', 23, 100, 2300, 24, 'demo' from quotes where id=$1`, [A.qid])).rejects.toThrow(/card_plan_one_active/);
      expect((await sb.pool.query(`select installation_status from quotes where id=$1`, [A.qid])).rows[0].installation_status).toBe('to_schedule');
      // instalação: 1ª mensalidade grátis; as demais ficam "no parcelamento" e NUNCA são cobradas de novo
      await install(A.qid);
      const ms = (await sb.pool.query(`select installment, status, amount_cents::int a, method from payments where quote_id=$1 and kind='monthly' order by installment, amount_cents`, [A.qid])).rows;
      expect(ms.length).toBe(48);
      expect(ms.filter((x: any) => x.installment === 1).every((x: any) => x.status === 'waived' && x.a === 0)).toBe(true);
      expect(ms.filter((x: any) => x.installment > 1).every((x: any) => x.status === 'card_plan' && x.method === 'cartao')).toBe(true);
      const d2 = await due(A.qid, 2);
      for (const d of [d2, plus(d2, 40), plus(d2, 400)]) { const r = await runBilling(tid, d); expect(r.charged).toBe(0); } // boletos/PIX de outras propostas podem sair; desta, nada no cartão
      expect((await sb.pool.query(`select count(*)::int n from payment_attempts where payment_id in (select id from payments where quote_id=$1 and kind='monthly')`, [A.qid])).rows[0].n).toBe(0);
      expect((await act(A.tk, { action: 'card_update', card: okCard('4444') })).status).toBe(409);
      expect((await act(A.tk, { action: 'method_change', method: 'pix' })).status).toBe(409);
      // cancelamento do serviço da moto: estorno parcial pedido (parcelas futuras do veículo), processado pelo financeiro uma única vez
      const moto = (await sb.pool.query(`select id, monthly_cents::int m from vehicles where quote_id=$1 order by monthly_cents limit 1`, [A.qid])).rows[0];
      await asUser(OWNER, `select public.staff_cancel_vehicle($1, 'Venda da moto', true)`, [moto.id]);
      const pl = (await sb.pool.query(`select id, refund_requested_cents::int r, total_cents::int t from card_installment_plans where quote_id=$1 and status='authorized'`, [A.qid])).rows[0];
      expect(pl.r).toBe(moto.m * 23);
      const rf = await refundCardPlan(tid, pl.id, 'teste');
      expect([rf.refunded_cents, rf.status]).toEqual([moto.m * 23, 'partially_refunded']);
      await expect(refundCardPlan(tid, pl.id, 'teste')).rejects.toThrow(/Nenhum estorno pendente/);
      const sched = repasseSchedule({ authorized_at: new Date().toISOString(), installments: 23, installment_cents: qa.m, fee_cents: 0, first_installment_days: 30, refunded_cents: moto.m * 23 });
      expect([sched.length, sched.reduce((s, x) => s + x.net, 0)]).toEqual([23, pl.t - moto.m * 23]);

      // ---------- Adesão por boleto + mensalidades no cartão com limite insuficiente → PIX (instalação liberada) ----------
      const C = await start('Caio Cartao', [{ category_id: await cat('carro'), quantity: 1, year: 2019 }], 12, { i0: 0 });
      const oc = Object.fromEntries((await call(`proposal/${C.tk}`, { headers: H })).json.sensitive.payment.options.map((o: any) => [o.method, o]));
      expect([oc.cartao.plan.ok, oc.cartao.plan.installments]).toEqual([true, 11]);
      expect((await act(C.tk, { action: 'submit_contract_data', person_type: 'pf', payment_method: 'cartao', adhesion_method: 'boleto', person: person('Caio Cartao', '86288366757') })).status).toBe(200);
      await sign(C.tk, 'Caio Cartao', '86288366757');
      const pc = (await sb.pool.query(`select id, method, boleto_line is not null has from payments where quote_id=$1 and kind='adhesion'`, [C.qid])).rows[0];
      expect([pc.method, pc.has]).toEqual(['boleto', true]); // adesão por boleto, independente das mensalidades
      await simulateBoletoPaid(tid, pc.id);
      expect((await sb.pool.query(`select installation_status from quotes where id=$1`, [C.qid])).rows[0].installation_status).toBe('not_released');
      expect((await act(C.tk, { action: 'card_plan_authorize', card: okCard('9995', 'nolimit') })).status).toBe(402);
      expect((await act(C.tk, { action: 'method_change', method: 'pix', confirm_monthly: 1 })).status).toBe(409); // valor conferido pelo cliente
      const sw = await act(C.tk, { action: 'method_change', method: 'pix', confirm_monthly: oc.pix.monthly });
      expect([sw.status, sw.json.monthly_cents]).toEqual([200, oc.pix.monthly]);
      const qc = (await sb.pool.query(`select payment_method, installation_status, contract_data->'payment_terms'->'changed_after_acceptance'->>'from' f from quotes where id=$1`, [C.qid])).rows[0];
      expect([qc.payment_method, qc.installation_status, qc.f]).toEqual(['pix', 'to_schedule', 'cartao']);

      // ---------- Regra do provedor/empresa: máximo de parcelas (ex.: 12x) bloqueia o cartão no contrato de 24 meses ----------
      await sb.pool.query(`update tenant_settings set payment_settings = jsonb_set(payment_settings, '{card_plan}', '{"max_installments":12}') where tenant_id=$1`, [tid]);
      const D = await start('Davi Doze', [{ category_id: await cat('carro'), quantity: 1, year: 2019 }], 24, { i0: 0 });
      const od = Object.fromEntries((await call(`proposal/${D.tk}`, { headers: H })).json.sensitive.payment.options.map((o: any) => [o.method, o]));
      expect([od.cartao.plan.ok, od.cartao.plan.reason]).toEqual([false, expect.stringMatching(/23x indisponível \(máximo 12x\)/)]);
      const dd = await act(D.tk, { action: 'submit_contract_data', person_type: 'pf', payment_method: 'cartao', adhesion_method: 'pix', person: person('Davi Doze', '86288366757') });
      expect([dd.status, dd.json.error]).toEqual([422, expect.stringMatching(/indisponível.*boleto ou PIX/)]);
      await sb.pool.query(`update tenant_settings set payment_settings = payment_settings - 'card_plan' where tenant_id=$1`, [tid]);

      // ---------- Boleto: carro Essencial 24 meses ----------
      const B = await start('Bruno Boleto', [{ category_id: await cat('carro'), quantity: 1, year: 2015 }], 24, { i0: 0 });
      const ob = Object.fromEntries((await call(`proposal/${B.tk}`, { headers: H })).json.sensitive.payment.options.map((o: any) => [o.method, o]));
      expect((await act(B.tk, { action: 'submit_contract_data', person_type: 'pf', due_day: 5, payment_method: 'boleto', person: person('Bruno Boleto', '11144477735') })).status).toBe(200);
      expect((await sb.pool.query(`select monthly_total_cents::int m from quotes where id=$1`, [B.qid])).rows[0].m).toBe(ob.boleto.monthly);
      expect(ob.boleto.monthly).toBe(4290 + 500);
      await sign(B.tk, 'Bruno Boleto', '11144477735');
      const pb = (await call(`proposal/${B.tk}`, { headers: H })).json.sensitive.payments.find((x: any) => x.kind === 'adhesion');
      expect([pb.method, pb.boleto_line?.slice(0, 5)]).toEqual(['boleto', '00000']); // boleto emitido no aceite (linha fictícia)
      const v2 = await act(B.tk, { action: 'boleto_issue', payment_id: pb.id });
      expect([v2.status, v2.json.line !== pb.boleto_line]).toEqual([200, true]); // 2ª via
      expect((await act(A.tk, { action: 'boleto_issue', payment_id: pb.id })).status).toBe(409); // outra forma / outra proposta
      await simulateBoletoPaid(tid, pb.id);
      expect((await call(`proposal/${B.tk}`)).json.quote.stage).toBe('installation');
      await install(B.qid);
      const b2 = await due(B.qid, 2);
      const rb = await runBilling(tid, plus(b2, -5));
      expect(rb.boletos).toBe(1); // somente a parcela do período (emitida 5 dias antes)
      const lines = (await sb.pool.query(`select installment, boleto_line is not null has, method, amount_cents::int a from payments where quote_id=$1 and kind='monthly' and installment in (2,3) order by installment`, [B.qid])).rows;
      expect(lines.map((l: any) => [l.installment, l.has, l.method, l.a])).toEqual([[2, true, 'boleto', 4790], [3, false, 'boleto', 4790]]);
      const p2 = (await sb.pool.query(`select id from payments where quote_id=$1 and installment=2`, [B.qid])).rows[0].id;
      await simulateBoletoPaid(tid, p2);
      expect((await sb.pool.query(`select status, simulated from payments where id=$1`, [p2])).rows[0]).toEqual({ status: 'approved', simulated: true });
      await expect(simulateBoletoPaid(tid, p2)).rejects.toThrow(/não está em aberto/);
    } finally {
      await sb.pool.query(`update tenants set is_demo=false where slug='rastrek-oeste'; alter table tenants add constraint tenants_real_not_demo check (not (is_demo and slug = 'rastrek-oeste'))`);
    }
  });

  it('automação de cobrança: vencimento só no boleto, PIX automático, webhook assinado (duplicidade, valor, estorno), inadimplência, troca de forma e cancelamento', async () => {
    const { runBilling, signWebhook } = await import('../netlify/functions/_lib/billing');
    const tid = (await sb.pool.query(`select id from tenants where slug='rastrek-oeste'`)).rows[0].id;
    const cat = async (slug: string) => (await sb.pool.query(`select id from vehicle_categories where slug=$1 and tenant_id=$2`, [slug, tid])).rows[0].id;
    const person = (name: string, doc: string) => ({ name, birth_date: '1980-01-01', document: doc, email: 'aut@exemplo.com', phone: '77944445555', address_zip: '47520000', address_street: 'Rua G', address_number: '7', address_district: 'Centro', address_city: 'Ibotirama', address_state: 'BA' });
    const V = '5555'; const H = { 'x-verify': V };
    let n = 0; const act = (tk: string, body: any) => call(`proposal/${tk}`, { body: { verify: V, ...body }, ip: `10.6.${Math.floor(n / 50)}.${n++ % 50}` });
    const start = async (name: string, items: any[], term: number) => {
      const r = await call('quotes', { body: { customer_type: 'pf', contact_name: name, whatsapp: '77944445555', city: 'Ibotirama', term, consent: true, items }, ip: `10.5.0.${name.length}` });
      expect(r.status).toBe(200);
      expect((await call(`proposal/${r.json.token}`, { body: { action: 'request_contract', term, tier: 'essencial' } })).status).toBe(200);
      return { tk: r.json.token as string, qid: (await sb.pool.query(`select id from quotes where code=$1`, [r.json.code])).rows[0].id as string };
    };
    const sign = async (tk: string, name: string, doc: string) => {
      const c = (await call(`proposal/${tk}`, { headers: H })).json.sensitive.contract;
      expect((await act(tk, { action: 'accept_contract', agree: true, name, document: doc, sha256: c.body_sha256 })).status).toBe(200);
    };
    const hook = (body: any, secret = 'segredo-de-teste', provider = 'demo') => call(`webhooks/pagamentos/${provider}`, { body, headers: { 'x-signature': signWebhook(secret, JSON.stringify(body)) }, ip: `10.4.0.${n++ % 200}` });

    // Empresa real: PIX automático e webhook não funcionam (sem provedor).
    process.env.PAYMENT_WEBHOOK_SECRET_DEMO = 'segredo-de-teste';
    await sb.pool.query(`alter table tenants drop constraint tenants_real_not_demo; update tenants set is_demo=true where slug='rastrek-oeste'`);
    try {
      // ---------- PIX: sem escolha de vencimento; cobrança da adesão gerada no aceite ----------
      const P = await start('Paulo Pix', [{ category_id: await cat('carro'), quantity: 1, year: 2016 }], 12);
      expect((await act(P.tk, { action: 'submit_contract_data', person_type: 'pf', payment_method: 'pix', person: person('Paulo Pix', '52998224725') })).status).toBe(200);
      const q1 = (await sb.pool.query(`select contract_data from quotes where id=$1`, [P.qid])).rows[0].contract_data;
      expect(q1.due_day).toBeNull(); expect(q1.payment_terms.text).toMatch(/dia da ativação/);
      const ct = (await call(`proposal/${P.tk}`, { headers: H })).json.sensitive.contract;
      expect(ct.rendered_body).toContain('ANEXO — FORMA DE PAGAMENTO ESCOLHIDA'); expect(ct.rendered_body).toContain('Forma de pagamento: Adesão: PIX. Mensalidades: PIX');
      await sign(P.tk, 'Paulo Pix', '52998224725');
      const pa = (await sb.pool.query(`select id, amount_cents::int a, pix_payload, provider_ref, status from payments where quote_id=$1 and kind='adhesion'`, [P.qid])).rows[0];
      expect(pa.pix_payload).toMatch(/^000201/); expect(pa.pix_payload).toContain('pix-demonstracao@rastrek.invalid'); expect(pa.status).toBe('awaiting');
      // Tela do cliente não confirma pagamento: só o aviso assinado do provedor.
      const body = { id: 'evt-1', type: 'payment.approved', provider_ref: pa.provider_ref, amount_cents: pa.a };
      expect((await call('webhooks/pagamentos/demo', { body, headers: { 'x-signature': 'sha256=' + '0'.repeat(64) } })).status).toBe(401);
      expect((await hook(body, 'outro-segredo')).status).toBe(401);
      expect((await hook({ ...body, id: 'evt-0', amount_cents: pa.a - 1 })).json.outcome).toBe('amount_mismatch');
      expect((await hook(body)).json.outcome).toBe('approved');
      expect((await hook(body)).json.duplicate_event).toBe(true); // mesmo evento repetido
      expect((await hook({ ...body, id: 'evt-2' })).json.outcome).toBe('duplicate_payment'); // pago duas vezes
      expect((await call(`proposal/${P.tk}`)).json.quote.stage).toBe('installation');
      expect((await sb.pool.query(`select count(*)::int n from notifications where type='payment_duplicate' and tenant_id=$1`, [tid])).rows[0].n).toBeGreaterThanOrEqual(1);
      // Ativação: vencimento no dia da ativação; PIX mensal gerado antes do vencimento.
      const vid = (await sb.pool.query(`select id from vehicles where quote_id=$1`, [P.qid])).rows[0].id;
      await sb.pool.query(`update vehicles set plate='PIX1A23', status='pending_install' where id=$1`, [vid]);
      await asUser(OWNER, `select public.staff_install_vehicle($1, $2::jsonb)`, [vid, JSON.stringify({ imei: '358000009900001' })]);
      const inst = (await sb.pool.query(`select to_char((installed_at at time zone 'America/Bahia')::date,'YYYY-MM-DD') d from vehicles where id=$1`, [vid])).rows[0].d as string;
      const m2 = (await sb.pool.query(`select id, to_char(due_date,'YYYY-MM-DD') d, amount_cents::int a, method from payments where vehicle_id=$1 and installment=2`, [vid])).rows[0];
      expect(Number(m2.d.slice(8))).toBe(Math.min(Number(inst.slice(8)), 30)); expect(m2.method).toBe('pix');
      expect((await sb.pool.query(`select amount_cents::int a, status from payments where vehicle_id=$1 and installment=1`, [vid])).rows[0]).toEqual({ a: 0, status: 'waived' });
      const plus = (d: string, k: number) => new Date(Date.parse(d + 'T12:00:00Z') + k * 86400000).toISOString().slice(0, 10);
      const r1 = await runBilling(tid, plus(m2.d, -5));
      expect(r1.pix).toBeGreaterThanOrEqual(1);
      expect((await sb.pool.query(`select pix_payload is not null has from payments where id=$1`, [m2.id])).rows[0].has).toBe(true);
      // Inadimplência pela minuta: aviso (1 dia), suspensão possível (15), rescisão possível (60); veículo não é bloqueado.
      await runBilling(tid, plus(m2.d, 1));
      expect((await sb.pool.query(`select dunning_stage from payments where id=$1`, [m2.id])).rows[0].dunning_stage).toBe('notice');
      await runBilling(tid, plus(m2.d, 15));
      expect((await sb.pool.query(`select dunning_stage from payments where id=$1`, [m2.id])).rows[0].dunning_stage).toBe('suspension');
      await runBilling(tid, plus(m2.d, 60));
      expect((await sb.pool.query(`select dunning_stage from payments where id=$1`, [m2.id])).rows[0].dunning_stage).toBe('rescission');
      expect((await sb.pool.query(`select status from vehicles where id=$1`, [vid])).rows[0].status).toBe('active');
      const st = (await sb.pool.query(`select count(*)::int n from quote_events where quote_id=$1 and type like 'dunning_%'`, [P.qid])).rows[0].n;
      await runBilling(tid, plus(m2.d, 61));
      expect((await sb.pool.query(`select count(*)::int n from quote_events where quote_id=$1 and type like 'dunning_%'`, [P.qid])).rows[0].n).toBe(st); // não repete avisos
      // Baixa automática do PIX atrasado e estorno.
      const pr = (await sb.pool.query(`select provider_ref from payments where id=$1`, [m2.id])).rows[0].provider_ref;
      expect((await hook({ id: 'evt-3', type: 'payment.approved', provider_ref: pr, amount_cents: m2.a })).json.outcome).toBe('approved');
      expect((await hook({ id: 'evt-4', type: 'payment.refunded', provider_ref: pr })).json.outcome).toBe('refunded');
      expect((await sb.pool.query(`select status from payments where id=$1`, [m2.id])).rows[0].status).toBe('refunded');
      // Sem recorrência no cartão: troca de PIX para cartão/boleto e cancelamento de recorrência não existem para o cliente.
      expect((await act(P.tk, { action: 'method_change', method: 'boleto' })).status).toBe(409);
      expect((await act(P.tk, { action: 'card_cancel' })).status).toBe(409);
      expect((await sb.pool.query(`select payment_method from quotes where id=$1`, [P.qid])).rows[0].payment_method).toBe('pix');
      // Cancelamento do serviço do veículo e devolução do equipamento em comodato.
      await expect(asUser(FIN, `select public.staff_cancel_vehicle($1, 'Pedido do cliente', false)`, [vid])).rejects.toThrow(/permission denied/);
      await asUser(OWNER, `select public.staff_cancel_vehicle($1, 'Pedido do cliente', false)`, [vid]);
      expect((await sb.pool.query(`select count(*)::int n from payments where vehicle_id=$1 and status='awaiting' and due_date >= current_date`, [vid])).rows[0].n).toBe(0);
      expect((await sb.pool.query(`select status, equipment_returned_at is null pend from vehicles where id=$1`, [vid])).rows[0]).toEqual({ status: 'inactive', pend: true });
      await asUser(OWNER, `select public.staff_equipment_return($1)`, [vid]);
      expect((await sb.pool.query(`select equipment_returned_at is not null ok from vehicles where id=$1`, [vid])).rows[0].ok).toBe(true);

      // ---------- Boleto: o dia de vencimento continua obrigatório ----------
      const B = await start('Bia Boleto', [{ category_id: await cat('moto'), quantity: 1, year: 2014 }], 24);
      expect((await act(B.tk, { action: 'submit_contract_data', person_type: 'pf', payment_method: 'boleto', person: person('Bia Boleto', '11144477735') })).status).toBe(422);
      expect((await act(B.tk, { action: 'submit_contract_data', person_type: 'pf', payment_method: 'boleto', due_day: 15, person: person('Bia Boleto', '11144477735') })).status).toBe(200);
      await sign(B.tk, 'Bia Boleto', '11144477735');
      expect((await sb.pool.query(`select boleto_line is not null has from payments where quote_id=$1 and kind='adhesion'`, [B.qid])).rows[0].has).toBe(true);
    } finally {
      delete process.env.PAYMENT_WEBHOOK_SECRET_DEMO;
      await sb.pool.query(`update tenants set is_demo=false where slug='rastrek-oeste'; alter table tenants add constraint tenants_real_not_demo check (not (is_demo and slug = 'rastrek-oeste'))`);
    }
    // Fora da demonstração: webhook recusado (sem segredo) e PIX automático indisponível.
    expect((await call('webhooks/pagamentos/demo', { body: { id: 'x', type: 'payment.approved' } })).status).toBe(503);
    expect((await call('webhooks/pagamentos/efi', { body: { id: 'x', type: 'payment.approved' } })).status).toBe(503);
  });

  it('frota grande (≥ 10) exige aprovação comercial com estoque disponível antes do contrato', async () => {
    const r = await call('quotes', { body: { customer_type: 'frota', contact_name: 'Gestor Ficticio', company_name: 'Transportes Ficticios', whatsapp: '77933334444', city: 'Ibotirama', term: 24, consent: true, items: [{ category_id: carro, quantity: 12, year: 2015 }] } });
    expect((await call(`proposal/${r.json.token}`, { body: { action: 'request_contract', tier: 'essencial' } })).status).toBe(409);
    const qid = (await sb.pool.query(`select id from quotes where code=$1`, [r.json.code])).rows[0].id;
    await expect(asUser(OWNER, `select public.staff_approve_fleet($1)`, [qid])).rejects.toThrow(/Equipamentos insuficientes/);
    for (let i = 0; i < 12; i++) await asUser(OWNER, `insert into equipment_stock(tenant_id, kind, identifier) select id, 'tracker', $1 from tenants where slug='rastrek-oeste'`, [`3590000000${String(10000 + i)}`]);
    await asUser(OWNER, `select public.staff_approve_fleet($1)`, [qid]);
    expect((await call(`proposal/${r.json.token}`, { body: { action: 'request_contract', tier: 'essencial' } })).status).toBe(200);
    expect((await sb.pool.query(`select count(*)::int n from quote_events where quote_id=$1 and type='fleet_approved'`, [qid])).rows[0].n).toBe(1);
  });

  it('fila de e-mails: sem provedor fica registrada; com provedor envia; falha é registrada para reenvio', async () => {
    const tid = (await sb.pool.query(`select id from tenants where slug='rastrek-oeste'`)).rows[0].id;
    await sb.pool.query(`insert into email_outbox(tenant_id,to_email,subject,body) values ($1,'x@exemplo.com','T1','corpo'),($1,'y@exemplo.com','T2','corpo')`, [tid]);
    delete process.env.RESEND_API_KEY;
    const a = await deliverOutbox(tid);
    expect(a.sent).toBe(0); expect(a.not_configured).toBeGreaterThanOrEqual(2);
    expect((await sb.pool.query(`select count(*)::int n from email_outbox where status='not_configured' and last_error is not null`)).rows[0].n).toBeGreaterThanOrEqual(2);
    process.env.RESEND_API_KEY = 'teste'; process.env.EMAIL_FROM = 'naoresponda@exemplo.com';
    const calls: string[] = [];
    const ok = await deliverOutbox(tid, (async (_u: any, init: any) => { const b = JSON.parse(init.body); calls.push(b.to[0]); return new Response('{}', { status: b.to[0] === 'y@exemplo.com' ? 500 : 200 }); }) as any);
    expect(ok.failed).toBe(1); expect(ok.sent).toBe(calls.length - 1);
    const y = (await sb.pool.query(`select status, attempts, last_error from email_outbox where to_email='y@exemplo.com'`)).rows[0];
    expect(y).toMatchObject({ status: 'failed', attempts: 1, last_error: 'HTTP 500' });
    const again = await deliverOutbox(tid, (async () => new Response('{}', { status: 200 })) as any);
    expect(again.sent).toBe(1);
    expect((await sb.pool.query(`select count(*)::int n from email_outbox where status <> 'sent'`)).rows[0].n).toBe(0);
    delete process.env.RESEND_API_KEY; delete process.env.EMAIL_FROM;
    // Rota administrativa exige autenticação.
    const r = await handler(new Request('http://x/api/admin/emails/send', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ tenant_id: tid }) }), {} as any);
    expect(r.status).toBe(401);
  });
  it('rate limit por IP na geração de orçamentos', async () => {
    let last = 0;
    for (let i = 0; i < 14; i++) last = (await call('quotes', { ip: '9.9.9.9', body: { customer_type: 'pf', contact_name: 'Spam Teste', whatsapp: `7795555${String(1000 + i)}`, city: 'X', term: 12, consent: true, items: [{ category_id: carro, quantity: 1, year: 2015 }] } })).status;
    expect(last).toBe(429);
  });
});
