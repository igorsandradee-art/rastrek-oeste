import { describe, it, expect } from 'vitest';
import { crc16, buildPixPayload } from '../src/shared/pix';
import { isCPF, isCNPJ, normalizePhone, isPlate } from '../src/shared/validators';
import { parseBRL, fmtBRL } from '../src/shared/money';
import { renderContract } from '../src/shared/contract';
import { stageOf } from '../src/shared/flow';

describe('PIX BR Code', () => {
  it('CRC16-CCITT-FALSE', () => expect(crc16('123456789')).toBe('29B1'));
  it('payload estático com valor e txid', () => {
    const p = buildPixPayload({ key: '12345678000195', name: 'Rastrek Oeste', city: 'Ibotirama', amountCents: 12990, txid: 'RO-2612-ABCDE' });
    expect(p.startsWith('000201')).toBe(true);
    expect(p).toContain('0014br.gov.bcb.pix');
    expect(p).toContain('5406129.90');
    expect(p).toContain('5802BR');
    expect(p).toContain('0511RO2612ABCDE');
    expect(p.slice(-8, -4)).toBe('6304');
    expect(crc16(p.slice(0, -4))).toBe(p.slice(-4));
  });
  it('remove acentos do nome/cidade', () => {
    const p = buildPixPayload({ key: 'a@b.com', name: 'João Comércio', city: 'Ibotirama' });
    expect(p).toContain('JOAO COMERCIO');
  });
});

describe('validações', () => {
  it('CPF/CNPJ', () => {
    expect(isCPF('529.982.247-25')).toBe(true);
    expect(isCPF('111.111.111-11')).toBe(false);
    expect(isCNPJ('11.222.333/0001-81')).toBe(true);
    expect(isCNPJ('11.222.333/0001-80')).toBe(false);
  });
  it('telefone e placa', () => {
    expect(normalizePhone('+55 (77) 99999-0000')).toBe('77999990000');
    expect(normalizePhone('123')).toBeNull();
    expect(isPlate('ABC1D23')).toBe(true);
    expect(isPlate('ABC-1234')).toBe(true);
    expect(isPlate('AB1234')).toBe(false);
  });
  it('dinheiro', () => {
    expect(parseBRL('129,90')).toBe(12990);
    expect(parseBRL('1.234,56')).toBe(123456);
    expect(parseBRL('34.90')).toBe(3490);
    expect(fmtBRL(12990).replace(/\s/g, ' ')).toBe('R$ 129,90');
  });
});

describe('contrato e fluxo', () => {
  it('renderiza campos e aponta ausentes', () => {
    const r = renderContract('A {{contratante.nome}} B {{plano.prazo}}', { 'contratante.nome': 'Maria' });
    expect(r.text).toBe('A Maria B —');
    expect(r.missing).toEqual(['plano.prazo']);
  });
  it('aceita metadados do sistema anterior sem tocar em chaves desconhecidas', () => {
    const r = renderContract('{nome} ({tipoPessoa}: {documento}) {{plano.nome}} {outro} {valorAdesao}', { nome: 'Ana', tipoPessoa: 'CPF', documento: '1', 'plano.nome': 'Premium' });
    expect(r.text).toBe('Ana (CPF: 1) Premium {outro} —');
    expect(r.missing).toEqual(['valorAdesao']);
  });
  const base = { quote_status: 'generated', partner_status: 'not_required', contract_status: 'not_started', payment_status: 'not_started',
    installation_status: 'not_released', client_status: 'lead', selected_tier: null, has_custom_items: false,
    valid_until: new Date(Date.now() + 86400000).toISOString(), partner_link: 'none', channel: 'conventional' };
  it('estágios da jornada', () => {
    expect(stageOf(base)).toBe('proposal');
    expect(stageOf({ ...base, valid_until: '2020-01-01' })).toBe('expired');
    expect(stageOf({ ...base, partner_status: 'pending', channel: 'xgs' })).toBe('partner_pending');
    expect(stageOf({ ...base, partner_status: 'rejected', channel: 'xgs' })).toBe('partner_rejected');
    expect(stageOf({ ...base, contract_status: 'data_pending' })).toBe('contract_data');
    expect(stageOf({ ...base, contract_status: 'accepted', payment_status: 'awaiting' })).toBe('payment');
    expect(stageOf({ ...base, contract_status: 'accepted', payment_status: 'proof_received' })).toBe('payment_review');
    expect(stageOf({ ...base, contract_status: 'accepted', payment_status: 'approved' })).toBe('installation');
    expect(stageOf({ ...base, installation_status: 'done', client_status: 'active' })).toBe('active');
  });
});
