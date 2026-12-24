import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { parseCSV, parseXLSX, validateFleet, FLEET_TEMPLATE } from '../src/admin/importSheet';
import { priceQuote } from '../src/shared/pricing';

const cats = [{ id: 'c1', name: 'Carro', slug: 'carro' }, { id: 'c2', name: 'Caminhão', slug: 'caminhao' }];

describe('importação de frota', () => {
  it('modelo de planilha é válido (CSV com ;)', () => {
    const v = validateFleet(parseCSV(FLEET_TEMPLATE), cats);
    expect(v.map((x) => x.ok)).toEqual([true, true]);
    expect(v[1].data).toMatchObject({ plate: null, plate_missing_reason: 'Veículo 0 km', category_id: 'c2', chassis: '9BWZZZ377VT004251', branch: 'Filial Barreiras' });
  });
  it('CSV com vírgula, aspas e acentos no cabeçalho', () => {
    const r = parseCSV('Placa,Categoria,Marca,Modelo,Ano,Cor,Apelido\n"ABC1D23",carro,Fiat,"Uno, Way",2019,Preto,"Diz ""oi"""\n');
    expect(r[0]).toMatchObject({ placa: 'ABC1D23', categoria: 'carro', modelo: 'Uno, Way', apelido: 'Diz "oi"' });
  });
  it('validação por linha: erros apontam a linha da planilha', () => {
    const r = parseCSV('placa;categoria;marca;modelo;ano;cor\nXYZ;Carro;Fiat;Uno;2019;Preto\nDEF1G23;Trator;Fiat;Uno;1900;\nABC1D23;Carro;Fiat;Uno;2019;Azul\nABC1D23;Carro;Fiat;Uno;2019;Azul\n');
    const v = validateFleet(r, cats, new Set(['QWE1R23']));
    expect(v[0]).toMatchObject({ line: 2, ok: false, errors: ['placa inválida'] });
    expect(v[1].errors).toEqual(expect.arrayContaining(['categoria não atendida: Trator', 'ano inválido', 'cor obrigatória']));
    expect(v[2].ok).toBe(true); expect(v[3].errors).toContain('placa repetida na planilha');
    expect(validateFleet(parseCSV('placa;categoria;marca;modelo;ano;cor\nQWE1R23;Carro;Fiat;Uno;2019;Azul'), cats, new Set(['QWE1R23']))[0].errors).toContain('placa já cadastrada');
  });
  it('Excel .xlsx com 300 veículos: leitura e validação rápidas', async () => {
    const buf = readFileSync(new URL('./fixtures/frota-300.xlsx', import.meta.url));
    const t0 = performance.now();
    const rows = await parseXLSX(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength));
    const v = validateFleet(rows, cats);
    const ms = performance.now() - t0;
    expect(rows).toHaveLength(300); expect(v.filter((x) => x.ok)).toHaveLength(300);
    expect(v[299].data).toMatchObject({ plate: null, plate_missing_reason: 'Veículo 0 km', branch: 'Filial Barreiras' });
    expect(new Set(v.map((x) => x.data.branch))).toEqual(new Set(['Matriz', 'Filial Barreiras']));
    expect(ms).toBeLessThan(1500);
  });
});

describe('desempenho do cálculo com frotas grandes', () => {
  it('1, 10, 50 e 300 veículos: preço automático até 49 e análise manual acima, em poucos milissegundos', async () => {
    const { cfg: cfgMod } = await import('./helpers/fleetCfg');
    for (const [n, auto] of [[1, true], [10, true], [50, false], [300, false]] as const) {
      const t0 = performance.now();
      const r = priceQuote(cfgMod(), { items: [{ key: 'a', category_id: 'carro', quantity: Math.ceil(n / 2) }, { key: 'b', category_id: 'caminhao', quantity: Math.floor(n / 2) || 0 }].filter((i) => i.quantity > 0), channel: 'conventional', term: 24 });
      expect(performance.now() - t0).toBeLessThan(50);
      expect(r.tiers.essencial.available).toBe(auto);
      if (!auto) expect(r.tiers.essencial.reason).toBe('fleet_custom');
    }
  });
});
