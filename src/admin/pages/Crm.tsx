import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { motion } from 'framer-motion';
import { Search } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { Input, Spinner, useToast, cx } from '@/components/ui';
import { fmtBRL } from '@/shared/money';
import { PageHeader, STATUS } from '../components';
import { useAdmin, useData } from '../ctx';

const STAGES = Object.entries(STATUS.pipeline_stage) as [string, [string, string]][];
const days = (d: string) => Math.floor((Date.now() - new Date(d).getTime()) / 86400000);

export default function Crm() {
  const { tenant } = useAdmin(); const toast = useToast(); const nav = useNavigate();
  const [q, setQ] = useState(''); const [drag, setDrag] = useState<string | null>(null); const [over, setOver] = useState<string | null>(null);
  const { data, loading, setData } = useData(() => supabase.from('quotes').select('id,code,contact_name,company_name,pipeline_stage,monthly_total_cents,pricing,created_at,customer_type,ref_code,partner_status,payment_status').eq('tenant_id', tenant!.id).gte('created_at', new Date(Date.now() - 180 * 86400000).toISOString()).order('created_at', { ascending: false }).limit(1500), [tenant?.id]);
  const rows = useMemo(() => (data ?? []).filter((r: any) => !q || `${r.code} ${r.contact_name} ${r.company_name ?? ''}`.toLowerCase().includes(q.toLowerCase())), [data, q]);
  const move = async (id: string, stage: string) => {
    const prev = data; setData((d: any) => d.map((r: any) => (r.id === id ? { ...r, pipeline_stage: stage } : r)));
    const reason = stage === 'perdido' ? prompt('Motivo da perda:') ?? '' : null;
    const r = await supabase.rpc('staff_set_stage', { p_quote: id, p_stage: stage, p_lost_reason: reason });
    if (r.error) { toast('error', r.error.message); setData(prev); }
  };
  return (
    <div>
      <PageHeader title="CRM" subtitle="Arraste os cards entre as etapas. Últimos 180 dias." actions={<div className="relative w-64"><Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-ink-400" /><Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar" className="h-10 pl-9 text-sm" /></div>} />
      {loading ? <div className="flex justify-center p-20"><Spinner /></div> : (
        <div className="-mx-4 flex gap-3 overflow-x-auto px-4 pb-4 sm:-mx-6 sm:px-6">
          {STAGES.map(([stage, [label]]) => {
            const col = rows.filter((r: any) => r.pipeline_stage === stage);
            const mrr = col.reduce((s: number, r: any) => s + (r.monthly_total_cents ?? r.pricing?.tiers?.essencial?.monthly ?? 0), 0);
            return (
              <div key={stage} onDragOver={(e) => { e.preventDefault(); setOver(stage); }} onDragLeave={() => setOver(null)} onDrop={() => { if (drag) move(drag, stage); setDrag(null); setOver(null); }}
                className={cx('flex w-72 shrink-0 flex-col rounded-2xl border bg-ink-900/60 transition-colors', over === stage ? 'border-gold-500/60 bg-gold-500/5' : 'border-white/5')}>
                <div className="flex items-center justify-between px-3 py-3"><p className="text-sm font-semibold">{label}</p><span className="text-xs text-ink-400">{col.length} · {fmtBRL(mrr)}</span></div>
                <div className="flex max-h-[70vh] flex-col gap-2 overflow-y-auto px-2 pb-2">
                  {col.map((r: any) => (
                    <motion.div layout key={r.id} draggable onDragStart={() => setDrag(r.id)} onClick={() => nav(`/admin/orcamentos/${r.id}`)}
                      className="cursor-grab rounded-xl border border-white/5 bg-ink-850 p-3 text-sm shadow-sm hover:border-white/15 active:cursor-grabbing">
                      <p className="truncate font-medium">{r.company_name || r.contact_name}</p>
                      <p className="mt-0.5 font-mono text-[11px] text-ink-400">{r.code}</p>
                      <div className="mt-2 flex items-center justify-between text-xs text-ink-300">
                        <span>{fmtBRL(r.monthly_total_cents ?? r.pricing?.tiers?.essencial?.monthly ?? 0)}/mês</span>
                        <span className={days(r.created_at) > 7 && !['ativo', 'perdido'].includes(stage) ? 'text-amber-300' : ''}>{days(r.created_at)}d</span>
                      </div>
                      {(r.partner_status === 'pending' || r.payment_status === 'proof_received') && <p className="mt-1.5 text-[11px] text-gold-300">{r.partner_status === 'pending' ? '• validação pendente' : '• comprovante a conferir'}</p>}
                    </motion.div>
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
