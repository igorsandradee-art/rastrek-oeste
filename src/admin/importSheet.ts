// Importação de planilhas (CSV e Excel .xlsx) sem dependências: o .xlsx é um ZIP com XML.
import { isPlate, normalizePlate } from '@/shared/validators';

export type Row = Record<string, string>;
const norm = (h: string) => h.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '');

/** CSV com ; ou , (detecta pelo cabeçalho), aspas e quebras de linha dentro de campos. */
export function parseCSV(text: string): Row[] {
  const t = text.replace(/^\uFEFF/, '');
  const first = t.split(/\r?\n/, 1)[0] ?? '';
  const sep = (first.match(/;/g)?.length ?? 0) >= (first.match(/,/g)?.length ?? 0) ? ';' : ',';
  const out: string[][] = []; let row: string[] = []; let cur = ''; let q = false;
  for (let i = 0; i < t.length; i++) {
    const c = t[i];
    if (q) { if (c === '"') { if (t[i + 1] === '"') { cur += '"'; i++; } else q = false; } else cur += c; continue; }
    if (c === '"') q = true;
    else if (c === sep) { row.push(cur); cur = ''; }
    else if (c === '\n' || c === '\r') { if (c === '\r' && t[i + 1] === '\n') i++; row.push(cur); out.push(row); row = []; cur = ''; }
    else cur += c;
  }
  if (cur || row.length) { row.push(cur); out.push(row); }
  return toRows(out);
}
function toRows(m: string[][]): Row[] {
  const rows = m.filter((r) => r.some((c) => c.trim() !== ''));
  if (!rows.length) return [];
  const head = rows[0].map(norm);
  return rows.slice(1).map((r) => Object.fromEntries(head.map((h, i) => [h, (r[i] ?? '').trim()])));
}

async function inflateRaw(data: Uint8Array): Promise<Uint8Array> {
  const ds = new DecompressionStream('deflate-raw');
  const buf = await new Response(new Blob([data as BlobPart]).stream().pipeThrough(ds)).arrayBuffer();
  return new Uint8Array(buf);
}
/** Lê os arquivos de um ZIP (diretório central). */
async function unzip(buf: ArrayBuffer, want: (name: string) => boolean): Promise<Record<string, string>> {
  const u8 = new Uint8Array(buf); const dv = new DataView(buf);
  let eocd = -1;
  for (let i = u8.length - 22; i >= Math.max(0, u8.length - 65557); i--) if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  if (eocd < 0) throw new Error('Arquivo Excel inválido');
  const n = dv.getUint16(eocd + 10, true); let p = dv.getUint32(eocd + 16, true);
  const out: Record<string, string> = {}; const dec = new TextDecoder();
  for (let k = 0; k < n; k++) {
    if (dv.getUint32(p, true) !== 0x02014b50) break;
    const method = dv.getUint16(p + 10, true), csize = dv.getUint32(p + 20, true);
    const nl = dv.getUint16(p + 28, true), el = dv.getUint16(p + 30, true), cl = dv.getUint16(p + 32, true), off = dv.getUint32(p + 42, true);
    const name = dec.decode(u8.subarray(p + 46, p + 46 + nl));
    if (want(name)) {
      const start = off + 30 + dv.getUint16(off + 26, true) + dv.getUint16(off + 28, true);
      const raw = u8.subarray(start, start + csize);
      out[name] = dec.decode(method === 0 ? raw : await inflateRaw(raw));
    }
    p += 46 + nl + el + cl;
  }
  return out;
}
const xmlText = (s: string) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');
const colIndex = (ref: string) => { let n = 0; for (const ch of ref.replace(/\d+/g, '')) n = n * 26 + (ch.charCodeAt(0) - 64); return n - 1; };
/** Primeira planilha do .xlsx. */
export async function parseXLSX(buf: ArrayBuffer): Promise<Row[]> {
  const files = await unzip(buf, (n) => n === 'xl/sharedStrings.xml' || /^xl\/worksheets\/sheet1\.xml$/.test(n));
  const sheet = files['xl/worksheets/sheet1.xml']; if (!sheet) throw new Error('Planilha não encontrada no arquivo');
  const shared = [...(files['xl/sharedStrings.xml'] ?? '').matchAll(/<si>([\s\S]*?)<\/si>/g)].map((m) => xmlText([...m[1].matchAll(/<t[^>]*>([\s\S]*?)<\/t>/g)].map((x) => x[1]).join('')));
  const matrix: string[][] = [];
  for (const r of sheet.matchAll(/<row[^>]*>([\s\S]*?)<\/row>/g)) {
    const row: string[] = [];
    for (const c of r[1].matchAll(/<c ([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const attrs = c[1]; const body = c[2] ?? '';
      const ref = /r="([A-Z]+\d+)"/.exec(attrs)?.[1]; const type = /t="(\w+)"/.exec(attrs)?.[1];
      const v = /<v>([\s\S]*?)<\/v>/.exec(body)?.[1] ?? /<t[^>]*>([\s\S]*?)<\/t>/.exec(body)?.[1] ?? '';
      const val = type === 's' ? shared[Number(v)] ?? '' : xmlText(v);
      row[ref ? colIndex(ref) : row.length] = val;
    }
    matrix.push(Array.from(row, (x) => x ?? ''));
  }
  return toRows(matrix);
}
export async function parseSheet(file: File): Promise<Row[]> {
  if (/\.xlsx$/i.test(file.name)) return parseXLSX(await file.arrayBuffer());
  if (/\.(csv|txt)$/i.test(file.name)) return parseCSV(await file.text());
  throw new Error('Use um arquivo .xlsx ou .csv');
}

// ---------- Frota: modelo, validação por linha ----------
export const FLEET_COLUMNS = ['placa', 'sem_placa_motivo', 'categoria', 'marca', 'modelo', 'ano', 'cor', 'chassi', 'renavam', 'motorizacao', 'apelido', 'filial'] as const;
export const FLEET_TEMPLATE = FLEET_COLUMNS.join(';') + '\n' + 'ABC1D23;;Carro;Volkswagen;Voyage;2020;Prata;;;1.6;Carro 01;Matriz\n' + ';Veículo 0 km;Caminhão;Volvo;FH 540;2025;Branco;9BWZZZ377VT004251;;;Caminhão 07;Filial Barreiras\n';
export interface FleetRow { line: number; ok: boolean; errors: string[]; data: Record<string, any> }
export function validateFleet(rows: Row[], categories: { id: string; name: string; slug: string }[], existingPlates: Set<string> = new Set()): FleetRow[] {
  const catBy = new Map<string, string>(); for (const c of categories) { catBy.set(norm(c.name), c.id); catBy.set(norm(c.slug), c.id); }
  const seen = new Set<string>(); const seenCh = new Set<string>(); const maxYear = new Date().getFullYear() + 1;
  return rows.map((r, i) => {
    const errors: string[] = []; const plateRaw = (r.placa ?? '').toUpperCase().replace(/[\s-]/g, '');
    let plate: string | null = null;
    if (plateRaw) { if (!isPlate(plateRaw)) errors.push('placa inválida'); else { plate = normalizePlate(plateRaw); if (seen.has(plate)) errors.push('placa repetida na planilha'); else if (existingPlates.has(plate)) errors.push('placa já cadastrada'); seen.add(plate); } }
    const reason = (r.sem_placa_motivo ?? '').trim();
    const chassis = (r.chassi ?? '').toUpperCase().replace(/\s/g, '') || null;
    if (!plate && !plateRaw && reason.length < 5) errors.push('sem placa: informe o motivo');
    if (chassis && !/^[A-HJ-NPR-Z0-9]{17}$/.test(chassis)) errors.push('chassi inválido');
    if (chassis) { if (seenCh.has(chassis)) errors.push('chassi repetido'); seenCh.add(chassis); }
    if (!plate && !chassis && !errors.length) errors.push('sem placa: informe o chassi');
    const category_id = catBy.get(norm(r.categoria ?? '')) ?? null; if (!category_id) errors.push(r.categoria ? `categoria não atendida: ${r.categoria}` : 'categoria obrigatória');
    const year = Number(r.ano); if (!(year >= 1950 && year <= maxYear)) errors.push('ano inválido');
    if (!(r.marca ?? '').trim() || !(r.modelo ?? '').trim()) errors.push('marca/modelo obrigatórios');
    if (!(r.cor ?? '').trim()) errors.push('cor obrigatória');
    return { line: i + 2, ok: !errors.length, errors, data: { plate, plate_missing_reason: plate ? null : reason || null, category_id, brand_name: (r.marca ?? '').trim(), model_name: (r.modelo ?? '').trim(),
      year: year || null, color: (r.cor ?? '').trim(), chassis, renavam: (r.renavam ?? '').replace(/\D/g, '') || null, engine: (r.motorizacao ?? '').trim() || null,
      nickname: (r.apelido ?? '').trim() || null, branch: (r.filial ?? '').trim() || null } };
  });
}
