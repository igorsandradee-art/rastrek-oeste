import { useEffect, useState } from 'react';
import { useParams, useNavigate, Link } from 'react-router-dom';
import { ArrowLeft, Link2, Copy, MessageCircle, Trash2, CheckCircle2, XCircle, FileText, Send } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { api } from '@/lib/api';
import { Button, Card, Badge, Select, Textarea, Modal, Notice, Spinner, useToast } from '@/components/ui';
import { VehicleImage, normalizeKind } from '@/components/vehicle/VehicleArt';
import { fmtBRL, fmtPct } from '@/shared/money';
import { fmtPhone, fmtDoc } from '@/shared/validators';
import { StatusBadge, STATUS, fmtDate } from '../components';
import { useAdmin } from '../ctx';
import { WA_LABEL, waMessage, waTo, type WaTemplate } from '../whats';

export default function QuoteDetail() {
  const { id } = useParams(); const nav = useNavigate();
  const { tenant, can } = useAdmin(); const toast = useToast();
  const [q, setQ] = useState<any>(null); const [items, setItems] = useState<any[]>([]); const [events, setEvents] = useState<any[]>([]);
  const [fin, setFin] = useState<any>(null); const [pv, setPv] = useState<any[]>([]); const [contract, setContract] = useState<any>(null);
  const [payments, setPayments] = useState<any[]>([]); const [inst, setInst] = useState<any>(null); const [cats, setCats] = useState<any[]>([]);
  const [link, setLink] = useState<string | null>(null); const [note, setNote] = useState(''); const [brand, setBrand] = useState('Rastrek Oeste');
  const [showContract, setShowContract] = useState(false); const [decision, setDecision] = useState<{ id: string; approve: boolean } | null>(null); const [decNotes, setDecNotes] = useState('');
  const [busy, setBusy] = useState<string | null>(null);

  const load = async () => {
    const [a, b, c, d, e, f, g, h, s, k] = await Promise.all([
      supabase.from('quotes').select('*').eq('id', id).single(),
      supabase.from('quote_items').select('*').eq('quote_id', id).order('sort'),
      supabase.from('quote_events').select('*').eq('quote_id', id).order('created_at', { ascending: false }),
      can('owner', 'financial') ? supabase.from('quote_financials').select('*').eq('quote_id', id).maybeSingle() : Promise.resolve({ data: null }),
      supabase.from('partner_validations').select('*').eq('quote_id', id).order('created_at'),
      supabase.from('contracts').select('*').eq('quote_id', id).maybeSingle(),
      supabase.from('payments').select('*').eq('quote_id', id).order('kind').order('installment'),
      supabase.from('installations').select('*').eq('quote_id', id).maybeSingle(),
      supabase.from('tenant_settings').select('brand_name').eq('tenant_id', tenant!.id).single(),
      supabase.from('vehicle_categories').select('id,kind').eq('tenant_id', tenant!.id),
    ]);
    if (a.error) { toast('error', 'Orçamento não encontrado'); nav('/admin/orcamentos'); return; }
    setQ(a.data); setItems(b.data ?? []); setEvents(c.data ?? []); setFin((d as any).data); setPv(e.data ?? []); setContract(f.data); setPayments(g.data ?? []); setInst(h.data);
    setBrand((s.data as any)?.brand_name ?? 'Rastrek Oeste'); setCats(k.data ?? []);
  };
  useEffect(() => { load(); }, [id]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!q) return <div className="flex justify-center p-20"><Spinner /></div>;

  const rpc = async (fn: string, args: any, ok: string) => {
    setBusy(fn); const r = await supabase.rpc(fn, args); setBusy(null);
    if (r.error) { toast('error', r.error.message); return false; } toast('success', ok); load(); return true;
  };
  const genLink = async () => {
    if (link || confirm('Gerar um novo link de acesso? O link anterior deixará de funcionar.')) {
      try { const r = await api<{ token: string }>('admin/link', { auth: true, body: { tenant_id: tenant!.id, quote_id: q.id } }); const l = `${location.origin}/p/${r.token}`; setLink(l); navigator.clipboard?.writeText(l); toast('success', 'Novo link gerado e copiado.'); }
      catch (e: any) { toast('error', e.message); }
    }
  };
  const sendWa = (t: WaTemplate) => window.open(waTo(q.whatsapp, waMessage(t, q, brand, link)), '_blank', 'noopener');
  const pending = pv.find((v) => v.status === 'pending');
  // Inclui a combinação por veículo escolhida pelo cliente ("mixed") quando ela difere dos planos únicos.
  const tiers = (['essencial', 'premium', 'mixed'] as const).filter((t) => q.pricing?.tiers?.[t] && (t !== 'mixed' || q.selected_tier === 'mixed' || (q.pricing.tiers.mixed.premiumUnits > 0 && q.pricing.tiers.mixed.plan === 'mixed')));
  const TL: Record<string, string> = { essencial: 'Essencial', premium: 'Premium', mixed: 'Por veículo (cliente)' };
  const snap = fin?.snapshot?.result;

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
        <div>
          <button onClick={() => nav(-1)} className="mb-2 inline-flex items-center gap-1 text-sm text-ink-300 hover:text-white"><ArrowLeft className="size-4" /> Voltar</button>
          <h1 className="text-2xl font-bold tracking-tight">{q.company_name || q.contact_name}</h1>
          <p className="mt-1 text-sm text-ink-300"><span className="font-mono">{q.code}</span> · {fmtDate(q.created_at, true)} · válida até {fmtDate(q.valid_until)}{q.is_manual && ' · proposta manual'}{q.margin_override && ' · margem liberada pelo proprietário'}</p>
          <div className="mt-3 flex flex-wrap gap-2">
            <StatusBadge group="pipeline_stage" value={q.pipeline_stage} /><StatusBadge group="quote_status" value={q.quote_status} />
            {q.partner_status !== 'not_required' && <span className="flex items-center gap-1 text-xs text-ink-400">Parceiro <StatusBadge group="partner_status" value={q.partner_status} /></span>}
            <span className="flex items-center gap-1 text-xs text-ink-400">Contrato <StatusBadge group="contract_status" value={q.contract_status} /></span>
            <span className="flex items-center gap-1 text-xs text-ink-400">Pagamento <StatusBadge group="payment_status" value={q.payment_status} /></span>
            <span className="flex items-center gap-1 text-xs text-ink-400">Instalação <StatusBadge group="installation_status" value={q.installation_status} /></span>
          </div>
        </div>
        {can('owner', 'commercial') && (
          <div className="flex flex-wrap gap-2">
            <Button variant="dark" onClick={genLink} icon={<Link2 className="size-4" />}>{link ? 'Novo link' : 'Gerar link do cliente'}</Button>
            <Select className="h-11 w-auto text-sm" value="" onChange={(e) => e.target.value && sendWa(e.target.value as WaTemplate)}>
              <option value="">WhatsApp: mensagem pronta…</option>{(Object.keys(WA_LABEL) as WaTemplate[]).map((k) => <option key={k} value={k}>{WA_LABEL[k]}</option>)}
            </Select>
            <Select className="h-11 w-auto text-sm" value={q.pipeline_stage} onChange={(e) => { const s = e.target.value; const reason = s === 'perdido' ? prompt('Motivo da perda:') ?? '' : null; rpc('staff_set_stage', { p_quote: q.id, p_stage: s, p_lost_reason: reason }, 'Etapa atualizada'); }}>
              {Object.entries(STATUS.pipeline_stage).map(([v, [l]]) => <option key={v} value={v}>{l}</option>)}
            </Select>
            {can('owner') && <Button variant="ghost" onClick={() => confirm('Excluir este lead definitivamente (LGPD)?') && rpc('staff_delete_lead', { p_quote: q.id }, 'Lead excluído').then((ok) => ok && nav('/admin/orcamentos'))} icon={<Trash2 className="size-4" />} />}
          </div>
        )}
      </div>
      {(q.pricing?.totalVehicles ?? 0) >= 10 && !['won', 'lost'].includes(q.quote_status) && (
        <Notice className="mb-4" tone={q.fleet_approved_at ? 'success' : 'warn'} title={q.fleet_approved_at ? `Frota aprovada em ${fmtDate(q.fleet_approved_at, true)}` : `Frota de ${q.pricing.totalVehicles} veículos aguarda aprovação comercial`}>
          {!q.fleet_approved_at && <div className="flex flex-wrap items-center gap-3"><span>Antes do contrato e do pagamento: confira margem saudável e estoque de rastreadores.</span>
            {can('owner', 'commercial') && <Button size="sm" loading={busy === 'staff_approve_fleet'} onClick={() => confirm('Confirma margem e disponibilidade de equipamentos para esta frota?') && rpc('staff_approve_fleet', { p_quote: q.id }, 'Frota aprovada')}>Aprovar frota</Button>}</div>}
        </Notice>)}
      {link && (
        <Notice tone="success" title="Link de acesso do cliente">
          <div className="mt-1 flex flex-wrap items-center gap-2"><code className="break-all rounded bg-black/30 px-2 py-1 text-xs">{link}</code>
            <Button size="sm" variant="dark" onClick={() => { navigator.clipboard.writeText(link); toast('success', 'Copiado'); }} icon={<Copy className="size-3.5" />}>Copiar</Button>
            <Button size="sm" variant="success" onClick={() => sendWa('link')} icon={<MessageCircle className="size-3.5" />}>Enviar no WhatsApp</Button></div>
          <p className="mt-2 text-xs opacity-80">Por segurança o link não fica salvo. Gere um novo sempre que precisar reenviar.</p>
        </Notice>
      )}

      {pending && can('owner', 'commercial') && (
        <Card className="border-amber-500/30 p-5">
          <p className="font-semibold">Validação de parceiro pendente — {pv.filter((v) => v.status === 'pending').map((v) => v.partner_slug.toUpperCase()).join(' + ')}{pending.offer_label ? ` (${pending.offer_label})` : ''}</p>
          <p className="mt-1 text-sm text-ink-300">Prazo: {fmtDate(pending.due_at, true)}. Consulte o parceiro externamente antes de decidir.</p>
          <div className="mt-4 flex flex-wrap gap-2">
            {pv.filter((v) => v.status === 'pending').map((v) => (
              <div key={v.id} className="flex gap-2">
                <Button variant="success" size="sm" onClick={() => setDecision({ id: v.id, approve: true })} icon={<CheckCircle2 className="size-4" />}>Aprovar {v.partner_slug.toUpperCase()}</Button>
                <Button variant="danger" size="sm" onClick={() => setDecision({ id: v.id, approve: false })} icon={<XCircle className="size-4" />}>Reprovar</Button>
              </div>
            ))}
          </div>
        </Card>
      )}

      <div className="grid gap-6 lg:grid-cols-[1.4fr_1fr]">
        <div className="space-y-6">
          <Card className="p-5">
            <p className="mb-3 font-semibold">Cliente</p>
            <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-1.5 text-sm">
              <dt className="text-ink-400">Tipo</dt><dd>{({ pf: 'Pessoa física', pj: 'Empresa', frota: 'Frota' } as any)[q.customer_type]}</dd>
              <dt className="text-ink-400">Contato</dt><dd>{q.contact_name}</dd>
              {q.trade_name && <><dt className="text-ink-400">Fantasia</dt><dd>{q.trade_name}</dd></>}
              {q.responsible_name && <><dt className="text-ink-400">Responsável</dt><dd>{q.responsible_name}</dd></>}
              <dt className="text-ink-400">WhatsApp</dt><dd><a className="text-gold-400" href={waTo(q.whatsapp, '')} target="_blank" rel="noreferrer">{fmtPhone(q.whatsapp)}</a></dd>
              {q.email && <><dt className="text-ink-400">E-mail</dt><dd>{q.email}</dd></>}
              {q.document && <><dt className="text-ink-400">Documento</dt><dd>{fmtDoc(q.document)}</dd></>}
              <dt className="text-ink-400">Cidade</dt><dd>{q.city}</dd>
              <dt className="text-ink-400">Parceria</dt><dd>{({ none: 'Nenhuma', xgs: 'XGS', marte: 'Marte Track', combo: 'XGS + Marte' } as any)[q.partner_link]}{q.partner_offer_label && ` · ${q.partner_offer_label}`} · preço aplicado: {q.channel}</dd>
              <dt className="text-ink-400">Origem</dt><dd>{q.ref_code ?? '—'} {q.utm_source && `· ${q.utm_source}/${q.utm_medium ?? ''}/${q.utm_campaign ?? ''}`}</dd>
              <dt className="text-ink-400">Consentimento</dt><dd>{fmtDate(q.consent_at, true)} (v{q.consent_version ?? '-'})</dd>
              {q.customer_id && <><dt className="text-ink-400">Cadastro</dt><dd><Link to="/admin/clientes" className="text-gold-400">Ver em clientes</Link></dd></>}
            </dl>
          </Card>

          <Card className="p-5">
            <p className="mb-3 font-semibold">Veículos</p>
            <div className="space-y-2">
              {items.map((it) => (
                <div key={it.id} className="flex items-center gap-3 rounded-xl bg-ink-850 p-2">
                  <VehicleImage src={it.image_url} kind={normalizeKind(cats.find((c) => c.id === it.category_id)?.kind)} alt="" className="h-10 w-20" showTag={false} />
                  <div className="flex-1 text-sm"><p className="font-medium">{[it.brand_name, it.model_name].filter(Boolean).join(' ') || it.category_name} {it.year ?? ''}</p><p className="text-xs text-ink-400">{it.category_name}</p></div>
                  <Badge tone="gold">×{it.quantity}</Badge>
                </div>
              ))}
            </div>
          </Card>

          <Card className="overflow-x-auto p-5">
            <p className="mb-3 font-semibold">Condições ({q.term_months} meses){q.selected_tier && <span className="ml-2 text-sm font-normal text-gold-300">Plano escolhido: {TL[q.selected_tier] ?? q.selected_tier}</span>}</p>
            <table className="w-full min-w-[480px] text-sm">
              <thead><tr className="text-left text-xs text-ink-400"><th className="py-1">Plano</th><th className="text-right">Adesão</th><th className="text-right">Mensal</th><th className="text-right">Convencional</th><th className="text-right">Total contrato</th>{snap && <><th className="text-right">Resultado</th><th className="text-right">Margem</th><th className="text-right">Payback</th></>}</tr></thead>
              <tbody>
                {tiers.map((t) => { const p = q.pricing.tiers[t]; const s = snap?.tiers?.[t]; return (
                  <tr key={t} className="border-t border-white/5">
                    <td className="py-2">{TL[t]} {!p.available && <Badge tone="red">indisponível</Badge>}{!p.available && t === 'premium' && <span className="ml-1 text-xs text-ink-400">(mostra os valores do Essencial)</span>}</td>
                    <td className="text-right">{fmtBRL(p.adhesion)}</td><td className="text-right font-semibold">{fmtBRL(p.monthly)}</td><td className="text-right text-ink-400">{fmtBRL(p.convMonthly)}</td><td className="text-right">{fmtBRL(p.contractTotal)}</td>
                    {snap && <><td className={`text-right ${s?.internal?.ok ? 'text-emerald-300' : 'text-red-300'}`}>{fmtBRL(s?.internal?.result)}</td><td className="text-right">{fmtPct(s?.internal?.marginBp ?? 0)}</td><td className="text-right">{s?.internal?.paybackMonths ? `${s.internal.paybackMonths}º mês` : '—'}</td></>}
                  </tr>); })}
              </tbody>
            </table>
            {(() => { // Composição do preço (somente no painel): acréscimo por ano e diferença da forma de pagamento.
              const ls = (snap?.tiers?.essencial?.lines ?? []).concat(snap?.tiers?.premium?.lines ?? []).filter((l: any) => l.ageSurcharge || l.paySurcharge);
              const seen = new Set<string>(); const uniq = ls.filter((l: any) => { const k = `${l.key}${l.appliedTier}`; if (seen.has(k)) return false; seen.add(k); return true; });
              return (q.payment_method || uniq.length) ? <div className="mt-3 rounded-xl bg-ink-850 p-3 text-xs text-ink-300">
                <p className="mb-1 font-semibold text-ink-100">Composição da mensalidade{q.payment_method ? ` — forma: ${({ cartao: 'cartão recorrente', boleto: 'boleto', pix: 'PIX' } as any)[q.payment_method]}` : ''}</p>
                {uniq.map((l: any) => <p key={l.key + l.appliedTier}>{l.category_name} {l.appliedTier === 'premium' ? 'Premium' : 'Essencial'}: {fmtBRL(l.unitMonthly - (l.ageSurcharge ?? 0) - (l.paySurcharge ?? 0))} base{l.ageSurcharge ? ` + ${fmtBRL(l.ageSurcharge)} ano do veículo` : ''}{l.paySurcharge ? ` ${l.paySurcharge > 0 ? '+' : '−'} ${fmtBRL(Math.abs(l.paySurcharge))} forma de pagamento` : ''} = {fmtBRL(l.unitMonthly)}/mês</p>)}
                {!uniq.length && <p>Sem acréscimos.</p>}
              </div> : null; })()}
            {tiers.some((t) => t === 'mixed') && <p className="mt-2 text-xs text-ink-300">Escolha do cliente: {(q.pricing.tiers.mixed.lines ?? []).map((l: any) => `${l.quantity}× ${l.category_name} ${l.appliedTier === 'premium' ? 'Premium' : 'Essencial'}`).join(' · ')}</p>}
            {snap && (['essencial', 'premium', 'mixed'] as const).filter((t) => tiers.includes(t) && snap.tiers?.[t]?.internal?.status === 'approval').map((t) => (
              <div key={t} className="mt-3 flex flex-wrap items-center gap-3 rounded-xl border border-amber-400/30 bg-amber-400/10 p-3 text-sm text-amber-200">
                <span>Plano {TL[t]}: margem de {fmtPct(snap.tiers[t].internal.marginBp)} — entre a mínima e a saudável, requer aprovação administrativa.</span>
                {q.margin_override ? <span className="font-semibold text-emerald-300">Aprovado</span>
                  : can('owner') && <Button size="sm" loading={busy === 'staff_approve_margin'} onClick={() => confirm('Aprovar esta margem para contratação?') && rpc('staff_approve_margin', { p_quote: q.id, p_tier: t }, 'Margem aprovada')}>Aprovar margem</Button>}
              </div>))}
            {snap && <p className="mt-2 text-xs text-ink-300">Dados financeiros internos (visíveis somente para proprietário/financeiro). Calculados em {fmtDate(fin.snapshot.computedAt, true)} com os custos vigentes.</p>}
          </Card>
        </div>

        <div className="space-y-6">
          <Card className="p-5">
            <div className="flex items-center justify-between"><p className="font-semibold">Contrato</p><StatusBadge group="contract_status" value={q.contract_status} /></div>
            {contract ? (
              <div className="mt-3 space-y-2 text-sm">
                <p className="text-ink-300">Modelo v{contract.template_version} · {contract.status === 'accepted' ? `aceito em ${fmtDate(contract.accepted_at, true)} por ${contract.accepted_name} (${fmtDoc(contract.accepted_document)})` : 'aguardando aceite'}</p>
                <p className="break-all font-mono text-[11px] text-ink-500">SHA-256 {contract.body_sha256}</p>
                <Button size="sm" variant="dark" onClick={() => setShowContract(true)} icon={<FileText className="size-4" />}>Ver contrato e evidências</Button>
              </div>
            ) : q.contract_status === 'awaiting_template' ? <Notice className="mt-3" tone="warn">Dados recebidos. Aprove um modelo contratual em <Link className="underline" to="/admin/contratos">Contratos</Link> para liberar o aceite.</Notice>
              : <p className="mt-2 text-sm text-ink-400">Ainda não gerado.</p>}
          </Card>
          <Card className="p-5">
            <div className="flex items-center justify-between"><p className="font-semibold">Pagamentos</p><Link to="/admin/pagamentos" className="text-xs text-gold-400">Conferir</Link></div>
            {payments.length ? (
              <div className="mt-3 max-h-60 space-y-1.5 overflow-y-auto text-sm">
                {payments.map((p) => <div key={p.id} className="flex items-center justify-between gap-2"><span>{p.kind === 'adhesion' ? 'Adesão' : `Mensalidade ${p.installment}`} <span className="text-xs text-ink-500">{p.due_date ? fmtDate(p.due_date) : ''}</span></span><span className="flex items-center gap-2">{fmtBRL(p.amount_cents)} <StatusBadge group="payment_status" value={p.status} /></span></div>)}
              </div>
            ) : <p className="mt-2 text-sm text-ink-400">Nenhum pagamento gerado.</p>}
          </Card>
          <Card className="p-5">
            <div className="flex items-center justify-between"><p className="font-semibold">Instalação</p><StatusBadge group="installation_status" value={q.installation_status} /></div>
            {inst ? <p className="mt-2 text-sm text-ink-300">{inst.scheduled_date ? `${fmtDate(inst.scheduled_date)} ${inst.scheduled_time ?? ''}` : 'A agendar'} · {inst.address ?? ''} <Link to="/admin/instalacoes" className="ml-1 text-gold-400">Gerenciar</Link></p> : <p className="mt-2 text-sm text-ink-400">Liberada após aprovação do pagamento.</p>}
          </Card>
          <Card className="p-5">
            <p className="mb-3 font-semibold">Histórico e anotações</p>
            <div className="flex gap-2">
              <Textarea value={note} onChange={(e) => setNote(e.target.value)} placeholder="Nova anotação…" className="min-h-12 text-sm" />
              <Button disabled={!note.trim()} loading={busy === 'staff_add_note'} onClick={async () => { if (await rpc('staff_add_note', { p_quote: q.id, p_message: note }, 'Anotação salva')) setNote(''); }} icon={<Send className="size-4" />} />
            </div>
            <ol className="mt-4 max-h-96 space-y-3 overflow-y-auto border-l border-white/10 pl-4">
              {events.map((e) => (
                <li key={e.id} className="relative text-sm">
                  <span className={`absolute -left-[21px] top-1.5 size-2.5 rounded-full ${e.actor === 'client' ? 'bg-sky-400' : e.actor === 'staff' ? 'bg-gold-500' : 'bg-ink-400'}`} />
                  <p className={e.type === 'note' ? 'whitespace-pre-wrap rounded-lg bg-white/[0.03] p-2' : ''}>{e.message}</p>
                  <p className="text-[11px] text-ink-500">{fmtDate(e.created_at, true)} · {e.actor === 'client' ? 'cliente' : e.actor === 'staff' ? 'equipe' : 'sistema'}</p>
                </li>
              ))}
            </ol>
          </Card>
        </div>
      </div>

      <Modal open={showContract} onClose={() => setShowContract(false)} title="Contrato" wide>
        {contract && <>
          <pre className="max-h-[55vh] overflow-y-auto whitespace-pre-wrap rounded-xl bg-white p-5 font-serif text-sm text-ink-900">{contract.rendered_body}</pre>
          {contract.evidence && <pre className="mt-4 overflow-x-auto rounded-xl bg-ink-850 p-4 text-xs text-ink-300">{Object.entries(contract.evidence).map(([k, v]) => `${k}: ${v}`).join('\n')}</pre>}
        </>}
      </Modal>
      <Modal open={!!decision} onClose={() => setDecision(null)} title={decision?.approve ? 'Aprovar vínculo com parceiro' : 'Reprovar vínculo com parceiro'}
        footer={<><Button variant="ghost" onClick={() => setDecision(null)}>Cancelar</Button><Button variant={decision?.approve ? 'success' : 'danger'} loading={busy === 'staff_decide_partner_validation'}
          onClick={async () => { if (await rpc('staff_decide_partner_validation', { p_id: decision!.id, p_approve: decision!.approve, p_notes: decNotes || null }, 'Decisão registrada')) { setDecision(null); setDecNotes(''); sendWa(decision!.approve ? 'partner_ok' : 'partner_no'); } }}>Confirmar</Button></>}>
        <p className="mb-3 text-sm text-ink-300">{decision?.approve ? 'Confirme que o vínculo foi verificado junto ao parceiro. A contratação com desconto será liberada no link do cliente.' : 'O cliente poderá seguir com valores convencionais mediante novo aceite.'}</p>
        <Textarea value={decNotes} onChange={(e) => setDecNotes(e.target.value)} placeholder="Observações (como foi verificado, contrato do parceiro, etc.)" />
        <p className="mt-2 text-xs text-ink-400">Depois de confirmar, abriremos o WhatsApp com a mensagem pronta — gere o link do cliente antes, se quiser incluí-lo.</p>
      </Modal>
    </div>
  );
}
