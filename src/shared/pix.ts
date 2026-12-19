// PIX estático (BR Code / EMV-MPM) conforme Manual de Padrões para Iniciação do Pix (BCB).
export function crc16(payload: string): string {
  let crc = 0xffff;
  for (let i = 0; i < payload.length; i++) {
    crc ^= payload.charCodeAt(i) << 8;
    for (let j = 0; j < 8; j++) crc = crc & 0x8000 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff;
  }
  return crc.toString(16).toUpperCase().padStart(4, '0');
}
const field = (id: string, value: string) => {
  if (value.length > 99) throw new Error(`Campo PIX ${id} excede 99 caracteres`);
  return id + String(value.length).padStart(2, '0') + value;
};
/** Remove acentos e caracteres fora do conjunto permitido. */
export const pixText = (s: string, max: number) =>
  s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^A-Za-z0-9 .\-]/g, '').trim().slice(0, max).toUpperCase();

export interface PixInput { key: string; name: string; city: string; amountCents?: number; txid?: string; description?: string }

export function normalizePixKey(key: string, type?: string | null) {
  const k = key.trim();
  if (type === 'phone') { const d = k.replace(/\D/g, ''); return d.startsWith('55') ? `+${d}` : `+55${d}`; }
  if (type === 'cpf' || type === 'cnpj') return k.replace(/\D/g, '');
  if (type === 'email') return k.toLowerCase();
  return k;
}

export function buildPixPayload(p: PixInput): string {
  const txid = (p.txid ? p.txid.replace(/[^A-Za-z0-9]/g, '').slice(0, 25) : '') || '***';
  const gui = field('00', 'br.gov.bcb.pix') + field('01', p.key) + (p.description ? field('02', pixText(p.description, 40)) : '');
  let payload = field('00', '01') + field('26', gui) + field('52', '0000') + field('53', '986');
  if (p.amountCents && p.amountCents > 0) payload += field('54', (p.amountCents / 100).toFixed(2));
  payload += field('58', 'BR') + field('59', pixText(p.name, 25) || 'RECEBEDOR') + field('60', pixText(p.city, 15) || 'BRASIL');
  payload += field('62', field('05', txid));
  payload += '6304';
  return payload + crc16(payload);
}
