import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { motion } from 'framer-motion';
import { Search, Download, ChevronUp, ChevronDown, Plus, Pencil, Trash2, Image as ImageIcon, Upload, FileSpreadsheet, FileText, FileDown } from 'lucide-react';
import { supabase, publicUrl } from '@/lib/supabase';
import { Button, Card, Input, Select, Textarea, Field, Modal, Switch, Badge, Spinner, EmptyState, useToast, cx } from '@/components/ui';
import { fmtBRL, parseBRL, centsToInput } from '@/shared/money';
import { useAdmin, type Role } from './ctx';

// ---------------- Status ----------------
type Tone = 'gold' | 'gray' | 'green' | 'red' | 'blue' | 'amber';
export const STATUS: Record<string, Record<string, [string, Tone]>> = {
  quote_status: { generated: ['Gerado', 'gray'], custom_analysis: ['Análise personalizada', 'amber'], negotiating: ['Em negociação', 'blue'], won: ['Fechado', 'green'], lost: ['Perdido', 'red'], expired: ['Expirado', 'gray'] },
  pipeline_stage: { novo: ['Novo', 'gray'], contato: ['Em contato', 'blue'], negociacao: ['Negociação', 'blue'], contratacao: ['Contratação', 'gold'], pagamento: ['Pagamento', 'amber'], instalacao: ['Instalação', 'amber'], ativo: ['Ativo', 'green'], perdido: ['Perdido', 'red'] },
  partner_status: { not_required: ['Não requer', 'gray'], pending: ['Pendente', 'amber'], approved: ['Aprovado', 'green'], rejected: ['Reprovado', 'red'] },
  contract_status: { not_started: ['Não iniciado', 'gray'], data_pending: ['Aguardando dados', 'amber'], awaiting_template: ['Aguardando modelo', 'amber'], awaiting_acceptance: ['Aguardando aceite', 'blue'], accepted: ['Aceito', 'green'] },
  payment_status: { not_started: ['—', 'gray'], awaiting: ['Aguardando', 'amber'], proof_received: ['Comprovante recebido', 'blue'], in_review: ['Em conferência', 'blue'], approved: ['Aprovado', 'green'], rejected: ['Rejeitado', 'red'], waived: ['Isento', 'gray'], cancelled: ['Cancelado', 'gray'], refunded: ['Estornado', 'gray'], card_plan: ['No parcelado do cartão', 'blue'] },
  installation_status: { not_released: ['Não liberada', 'gray'], to_schedule: ['A agendar', 'amber'], scheduled: ['Agendada', 'blue'], done: ['Concluída', 'green'], cancelled: ['Cancelada', 'gray'] },
  client_status: { lead: ['Lead', 'gray'], contracting: ['Contratando', 'blue'], active: ['Ativo', 'green'], inactive: ['Inativo', 'gray'] },
  vehicle_status: { pending_data: ['Aguardando cadastro', 'gray'], pending_install: ['Aguardando instalação', 'amber'], active: ['Ativo', 'green'], inactive: ['Inativo', 'gray'] },
  validation: { pending: ['Pendente', 'amber'], approved: ['Aprovado', 'green'], rejected: ['Reprovado', 'red'] },
  template: { draft: ['Rascunho', 'amber'], approved: ['Aprovado', 'green'], archived: ['Arquivado', 'gray'] },
};
export function StatusBadge({ group, value }: { group: keyof typeof STATUS; value: string | null | undefined }) {
  const s = STATUS[group][value ?? ''] ?? [value ?? '—', 'gray' as Tone];
  return <Badge tone={s[1]}>{s[0]}</Badge>;
}
export const statusText = (group: keyof typeof STATUS, v: string | null | undefined) => STATUS[group][v ?? '']?.[0] ?? v ?? '';
export const fmtDate = (d: string | null | undefined, time = false) => (d ? new Date(d.length === 10 ? d + 'T12:00:00' : d).toLocaleString('pt-BR', time ? { dateStyle: 'short', timeStyle: 'short' } : { dateStyle: 'short' }) : '—');

export function PageHeader({ title, subtitle, actions }: { title: string; subtitle?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="mb-6 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
      <div><h1 className="text-2xl font-bold tracking-tight">{title}</h1>{subtitle && <p className="mt-1 text-sm text-ink-300">{subtitle}</p>}</div>
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
    </div>
  );
}

export function Stat({ label, value, hint, icon, tone }: { label: string; value: ReactNode; hint?: ReactNode; icon?: ReactNode; tone?: 'gold' | 'green' | 'amber' }) {
  return (
    <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }}>
      <Card className="p-5">
        <div className="flex items-center justify-between text-sm text-ink-300">{label}<span className={cx(tone === 'gold' ? 'text-gold-400' : tone === 'green' ? 'text-emerald-400' : tone === 'amber' ? 'text-amber-400' : 'text-ink-400')}>{icon}</span></div>
        <p className="mt-2 text-2xl font-bold tracking-tight">{value}</p>
        {hint && <p className="mt-1 text-xs text-ink-400">{hint}</p>}
      </Card>
    </motion.div>
  );
}

// ---------------- Exportação ----------------
export interface Col<T> { key: string; label: string; render?: (r: T) => ReactNode; value?: (r: T) => string | number | null; sortable?: boolean; className?: string }
const cellValue = <T,>(c: Col<T>, r: T) => (c.value ? c.value(r) : (r as any)[c.key]) ?? '';

export async function exportRows<T>(kind: 'csv' | 'xlsx' | 'pdf', name: string, cols: Col<T>[], rows: T[]) {
  const head = cols.map((c) => c.label);
  const body = rows.map((r) => cols.map((c) => cellValue(c, r)));
  const stamp = new Date().toISOString().slice(0, 10);
  if (kind === 'csv') {
    const esc = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const csv = '\ufeff' + [head, ...body].map((l) => l.map(esc).join(';')).join('\r\n');
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' })); a.download = `${name}-${stamp}.csv`; a.click();
  } else if (kind === 'xlsx') {
    const { default: writeXlsxFile } = await import('write-excel-file/browser');
    const data = [head.map((h) => ({ value: h, fontWeight: 'bold' as const })), ...body.map((l) => l.map((v) => ({ type: typeof v === 'number' ? Number : String, value: typeof v === 'number' ? v : String(v ?? '') } as any)))];
    await (writeXlsxFile as any)(data).toFile(`${name}-${stamp}.xlsx`);
  } else {
    const { jsPDF } = await import('jspdf'); const { default: autoTable } = await import('jspdf-autotable');
    const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
    doc.setFontSize(13); doc.text(`${name} — ${new Date().toLocaleString('pt-BR')}`, 12, 12);
    autoTable(doc, { startY: 17, head: [head], body: body.map((l) => l.map(String)), styles: { fontSize: 7.5 }, headStyles: { fillColor: [17, 17, 19] } });
    doc.save(`${name}-${stamp}.pdf`);
  }
}

export function ExportMenu<T>({ name, cols, rows }: { name: string; cols: Col<T>[]; rows: T[] }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="relative">
      <Button variant="dark" size="sm" onClick={() => setOpen(!open)} icon={<Download className="size-4" />}>Exportar</Button>
      {open && (
        <div className="absolute right-0 top-11 z-20 w-44 overflow-hidden rounded-xl border border-white/10 bg-ink-850 shadow-xl" onMouseLeave={() => setOpen(false)}>
          {([['csv', 'CSV', FileDown], ['xlsx', 'Excel', FileSpreadsheet], ['pdf', 'PDF', FileText]] as const).map(([k, l, I]) => (
            <button key={k} onClick={() => { setOpen(false); exportRows(k, name, cols, rows); }} className="flex w-full items-center gap-2 px-4 py-2.5 text-left text-sm hover:bg-white/5"><I className="size-4 text-ink-300" />{l}</button>
          ))}
        </div>
      )}
    </div>
  );
}

// ---------------- Tabela ----------------
export function DataTable<T extends Record<string, any>>({ rows, cols, loading, searchKeys, filters, onRow, exportName, toolbar, empty, pageSize = 25 }: {
  rows: T[] | null; cols: Col<T>[]; loading?: boolean; searchKeys?: string[]; exportName?: string; toolbar?: ReactNode; empty?: string; pageSize?: number;
  filters?: { key: string; label: string; options: { value: string; label: string }[]; get?: (r: T) => string }[]; onRow?: (r: T) => void;
}) {
  const [q, setQ] = useState('');
  const [fv, setFv] = useState<Record<string, string>>({});
  const [sort, setSort] = useState<{ k: string; d: 1 | -1 } | null>(null);
  const [page, setPage] = useState(0);
  const filtered = useMemo(() => {
    let r = rows ?? [];
    if (q && searchKeys) { const s = q.toLowerCase(); r = r.filter((x) => searchKeys.some((k) => String(k.split('.').reduce((o: any, p) => o?.[p], x) ?? '').toLowerCase().includes(s))); }
    for (const f of filters ?? []) if (fv[f.key]) r = r.filter((x) => (f.get ? f.get(x) : String(x[f.key])) === fv[f.key]);
    if (sort) { const c = cols.find((c) => c.key === sort.k)!; r = [...r].sort((a, b) => { const va = cellValue(c, a), vb = cellValue(c, b); return (va > vb ? 1 : va < vb ? -1 : 0) * sort.d; }); }
    return r;
  }, [rows, q, fv, sort, searchKeys, filters, cols]);
  const pages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const view = filtered.slice(page * pageSize, page * pageSize + pageSize);
  return (
    <Card className="overflow-hidden">
      <div className="flex flex-wrap items-center gap-2 border-b border-white/5 p-3">
        {searchKeys && (
          <div className="relative min-w-[200px] flex-1">
            <Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-ink-400" />
            <Input value={q} onChange={(e) => { setQ(e.target.value); setPage(0); }} placeholder="Buscar…" className="h-10 pl-9 text-sm" />
          </div>
        )}
        {filters?.map((f) => (
          <Select key={f.key} value={fv[f.key] ?? ''} onChange={(e) => { setFv({ ...fv, [f.key]: e.target.value }); setPage(0); }} className="h-10 w-auto min-w-[150px] text-sm">
            <option value="">{f.label}: todos</option>{f.options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
          </Select>
        ))}
        <div className="ml-auto flex gap-2">{toolbar}{exportName && <ExportMenu name={exportName} cols={cols} rows={filtered} />}</div>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-white/5 text-left text-xs uppercase tracking-wide text-ink-400">
              {cols.map((c) => (
                <th key={c.key} className={cx('whitespace-nowrap px-4 py-3 font-medium', c.className)}>
                  {c.sortable !== false ? (
                    <button className="inline-flex items-center gap-1 hover:text-white" onClick={() => setSort(sort?.k === c.key ? { k: c.key, d: sort.d === 1 ? -1 : 1 } : { k: c.key, d: 1 })}>
                      {c.label}{sort?.k === c.key && (sort.d === 1 ? <ChevronUp className="size-3" /> : <ChevronDown className="size-3" />)}
                    </button>
                  ) : c.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {view.map((r, i) => (
              <tr key={r.id ?? i} onClick={() => onRow?.(r)} className={cx('border-b border-white/[0.03] transition-colors', onRow && 'cursor-pointer hover:bg-white/[0.03]')}>
                {cols.map((c) => <td key={c.key} className={cx('px-4 py-3 align-middle', c.className)}>{c.render ? c.render(r) : String(cellValue(c, r) ?? '')}</td>)}
              </tr>
            ))}
          </tbody>
        </table>
        {loading && <div className="flex justify-center p-10"><Spinner /></div>}
        {!loading && !filtered.length && <EmptyState title={empty ?? 'Nenhum registro encontrado'} />}
      </div>
      {pages > 1 && (
        <div className="flex items-center justify-between border-t border-white/5 px-4 py-3 text-sm text-ink-300">
          <span>{filtered.length} registros</span>
          <div className="flex items-center gap-2">
            <Button size="sm" variant="ghost" disabled={page === 0} onClick={() => setPage(page - 1)}>Anterior</Button>
            <span>{page + 1}/{pages}</span>
            <Button size="sm" variant="ghost" disabled={page >= pages - 1} onClick={() => setPage(page + 1)}>Próxima</Button>
          </div>
        </div>
      )}
    </Card>
  );
}

// ---------------- Upload de imagem ----------------
/** Otimiza fotos no navegador antes do envio: até 800 px de largura, WebP (mantém transparência). SVG segue sem alteração. */
export async function optimizeImage(f: File, maxW = 800, quality = 0.82): Promise<{ blob: Blob; type: string; ext: string }> {
  if (f.type === 'image/svg+xml' || typeof createImageBitmap !== 'function') return { blob: f, type: f.type, ext: f.name.split('.').pop()?.toLowerCase() ?? 'img' };
  const bmp = await createImageBitmap(f);
  const scale = Math.min(1, maxW / bmp.width);
  const w = Math.round(bmp.width * scale), h = Math.round(bmp.height * scale);
  const canvas = document.createElement('canvas'); canvas.width = w; canvas.height = h;
  const ctx = canvas.getContext('2d'); if (!ctx) return { blob: f, type: f.type, ext: 'img' };
  ctx.imageSmoothingQuality = 'high'; ctx.drawImage(bmp, 0, 0, w, h); bmp.close?.();
  const blob = await new Promise<Blob | null>((res) => canvas.toBlob(res, 'image/webp', quality));
  // Usa o original se o navegador não gerar WebP ou se ele já for menor.
  if (!blob || blob.type !== 'image/webp' || (blob.size >= f.size && scale === 1)) return { blob: f, type: f.type, ext: f.name.split('.').pop()?.toLowerCase() ?? 'img' };
  return { blob, type: 'image/webp', ext: 'webp' };
}
export function ImageUpload({ bucket, value, onChange, label = 'Imagem', hint }: { bucket: 'catalog' | 'branding'; value: string | null; onChange: (url: string | null) => void; label?: string; hint?: string }) {
  const { tenant } = useAdmin();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const upload = async (f: File) => {
    if (!['image/webp', 'image/png', 'image/jpeg', 'image/svg+xml'].includes(f.type)) return toast('error', 'Use WebP, PNG, JPG ou SVG.');
    if (f.size > 15 * 1024 * 1024) return toast('error', 'Máximo 15 MB.');
    setBusy(true);
    const o = await optimizeImage(f).catch(() => ({ blob: f as Blob, type: f.type, ext: f.name.split('.').pop()?.toLowerCase() ?? 'img' }));
    if (o.blob.size > 3 * 1024 * 1024) { setBusy(false); return toast('error', 'Imagem muito grande mesmo após otimização (máx. 3 MB).'); }
    const path = `${tenant!.id}/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${o.ext}`;
    const r = await supabase.storage.from(bucket).upload(path, o.blob, { contentType: o.type, cacheControl: '31536000' });
    setBusy(false);
    if (r.error) return toast('error', r.error.message);
    onChange(publicUrl(bucket, path));
  };
  return (
    <Field label={label} hint={hint ?? 'Foto lateral com fundo transparente (PNG/WebP). Otimizada automaticamente para carregar rápido.'}>
      <div className="flex items-center gap-3">
        <div className="flex size-20 items-center justify-center overflow-hidden rounded-xl border border-white/10 bg-[conic-gradient(#222_25%,#2b2b2b_0_50%,#222_0_75%,#2b2b2b_0)] bg-[length:14px_14px]">
          {value ? <img src={value} alt="" className="h-full w-full object-contain" /> : <ImageIcon className="size-6 text-ink-400" />}
        </div>
        <label className={cx('inline-flex h-10 cursor-pointer items-center gap-2 rounded-xl border border-white/15 px-4 text-sm font-semibold hover:border-gold-500/60', busy && 'opacity-50')}>
          {busy ? <Spinner className="size-4" /> : <Upload className="size-4" />} {value ? 'Substituir' : 'Enviar'}
          <input type="file" accept="image/webp,image/png,image/jpeg,image/svg+xml" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) upload(f); e.target.value = ''; }} />
        </label>
        {value && <Button size="sm" variant="ghost" onClick={() => onChange(null)}>Remover</Button>}
      </div>
    </Field>
  );
}

// ---------------- CRUD genérico (editor visual, sem JSON) ----------------
export type FieldDef = {
  key: string; label: string; type: 'text' | 'textarea' | 'number' | 'money' | 'percent' | 'bool' | 'select' | 'date' | 'datetime' | 'image';
  options?: { value: string; label: string }[]; required?: boolean; hint?: string; bucket?: 'catalog' | 'branding'; nullable?: boolean; full?: boolean;
};
export function FieldInput({ f, value, onChange }: { f: FieldDef; value: any; onChange: (v: any) => void }) {
  switch (f.type) {
    case 'textarea': return <Field label={f.label} hint={f.hint}><Textarea value={value ?? ''} onChange={(e) => onChange(e.target.value)} /></Field>;
    case 'number': return <Field label={f.label} hint={f.hint}><Input type="number" value={value ?? ''} onChange={(e) => onChange(e.target.value === '' ? null : Number(e.target.value))} /></Field>;
    case 'money': return <Field label={f.label} hint={f.hint}><div className="relative"><span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-sm text-ink-400">R$</span><Input inputMode="decimal" className="pl-10" defaultValue={value == null ? '' : centsToInput(value)} onBlur={(e) => onChange(e.target.value === '' && f.nullable ? null : parseBRL(e.target.value))} /></div></Field>;
    case 'percent': return <Field label={f.label} hint={f.hint}><div className="relative"><Input inputMode="decimal" className="pr-9" defaultValue={value == null ? '' : String(value / 100).replace('.', ',')} onBlur={(e) => onChange(e.target.value === '' ? (f.nullable ? null : 0) : Math.round(parseFloat(e.target.value.replace(',', '.')) * 100))} /><span className="absolute right-3.5 top-1/2 -translate-y-1/2 text-sm text-ink-400">%</span></div></Field>;
    case 'bool': return <div className="pt-6"><Switch checked={!!value} onChange={onChange} label={f.label} /></div>;
    case 'select': return <Field label={f.label} hint={f.hint}><Select value={value ?? ''} onChange={(e) => onChange(e.target.value || null)}><option value="">—</option>{f.options?.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}</Select></Field>;
    case 'date': return <Field label={f.label} hint={f.hint}><Input type="date" value={value?.slice(0, 10) ?? ''} onChange={(e) => onChange(e.target.value || null)} /></Field>;
    case 'datetime': return <Field label={f.label} hint={f.hint}><Input type="datetime-local" value={value ? new Date(value).toISOString().slice(0, 16) : ''} onChange={(e) => onChange(e.target.value ? new Date(e.target.value).toISOString() : null)} /></Field>;
    case 'image': return <ImageUpload bucket={f.bucket ?? 'catalog'} value={value} onChange={onChange} label={f.label} hint={f.hint} />;
    default: return <Field label={f.label} hint={f.hint}><Input value={value ?? ''} onChange={(e) => onChange(e.target.value)} /></Field>;
  }
}

export function CrudPage<T extends { id: string }>({ table, title, subtitle, fields, cols, defaults = {}, order = 'sort', editRoles = ['owner'], deleteRoles = ['owner'], searchKeys, filters, extraQuery, exportName, beforeSave }: {
  table: string; title: string; subtitle?: ReactNode; fields: FieldDef[]; cols: Col<T>[]; defaults?: Record<string, any>; order?: string; editRoles?: Role[]; deleteRoles?: Role[];
  searchKeys?: string[]; filters?: Parameters<typeof DataTable<T>>[0]['filters']; extraQuery?: (q: any) => any; exportName?: string; beforeSave?: (row: any) => string | null;
}) {
  const { tenant, can } = useAdmin();
  const toast = useToast();
  const [rows, setRows] = useState<T[] | null>(null);
  const [editing, setEditing] = useState<any | null>(null);
  const [saving, setSaving] = useState(false);
  const load = async () => {
    let q = supabase.from(table).select('*').eq('tenant_id', tenant!.id);
    if (extraQuery) q = extraQuery(q);
    const r = await q.order(order, { ascending: true });
    if (r.error) toast('error', r.error.message); else setRows(r.data as T[]);
  };
  useEffect(() => { if (tenant) load(); }, [tenant?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const save = async () => {
    const missing = fields.filter((f) => f.required && (editing[f.key] == null || editing[f.key] === ''));
    if (missing.length) return toast('error', `Preencha: ${missing.map((m) => m.label).join(', ')}`);
    const err = beforeSave?.(editing); if (err) return toast('error', err);
    setSaving(true);
    const payload: any = { tenant_id: tenant!.id }; for (const f of fields) payload[f.key] = editing[f.key] ?? (f.type === 'bool' ? false : null);
    const r = editing.id ? await supabase.from(table).update(payload).eq('id', editing.id) : await supabase.from(table).insert(payload);
    setSaving(false);
    if (r.error) return toast('error', r.error.message);
    toast('success', 'Salvo!'); setEditing(null); load();
  };
  const remove = async (row: T) => {
    if (!confirm('Excluir este registro? Esta ação não pode ser desfeita.')) return;
    const r = await supabase.from(table).delete().eq('id', row.id);
    if (r.error) toast('error', r.error.message.includes('foreign') ? 'Registro em uso — desative em vez de excluir.' : r.error.message); else { toast('success', 'Excluído'); load(); }
  };
  const canEdit = can(...editRoles);
  const allCols: Col<T>[] = [...cols, ...(canEdit ? [{ key: '_a', label: '', sortable: false, className: 'w-24 text-right', render: (r: T) => (
    <div className="flex justify-end gap-1" onClick={(e) => e.stopPropagation()}>
      <button className="rounded-lg p-2 text-ink-300 hover:bg-white/5 hover:text-white" onClick={() => setEditing({ ...r })} aria-label="Editar"><Pencil className="size-4" /></button>
      {can(...deleteRoles) && <button className="rounded-lg p-2 text-ink-300 hover:bg-red-500/10 hover:text-red-400" onClick={() => remove(r)} aria-label="Excluir"><Trash2 className="size-4" /></button>}
    </div>) }] : [])];
  return (
    <div>
      <PageHeader title={title} subtitle={subtitle} actions={canEdit && <Button onClick={() => setEditing({ ...defaults })} icon={<Plus className="size-4" />}>Adicionar</Button>} />
      <DataTable rows={rows} cols={allCols} loading={!rows} searchKeys={searchKeys} filters={filters} exportName={exportName} onRow={canEdit ? (r) => setEditing({ ...r }) : undefined} />
      <Modal open={!!editing} onClose={() => setEditing(null)} title={editing?.id ? `Editar — ${title}` : `Novo — ${title}`} wide={fields.length > 6}
        footer={<><Button variant="ghost" onClick={() => setEditing(null)}>Cancelar</Button><Button loading={saving} onClick={save}>Salvar</Button></>}>
        {editing && <div className="grid gap-4 sm:grid-cols-2">{fields.map((f) => <div key={f.key} className={f.full || f.type === 'textarea' || f.type === 'image' ? 'sm:col-span-2' : ''}><FieldInput f={f} value={editing[f.key]} onChange={(v) => setEditing((e: any) => ({ ...e, [f.key]: v }))} /></div>)}</div>}
      </Modal>
    </div>
  );
}
export const moneyCell = (k: string) => (r: any) => fmtBRL(r[k]);
