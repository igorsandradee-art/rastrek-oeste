import { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { CreditCard, Barcode, QrCode, Copy, ShieldCheck, Lock, RefreshCw, CheckCircle2, FileDown } from 'lucide-react';
import { api } from '@/lib/api';
import { Button, Card, Field, Input, Notice, Badge, useToast, cx } from '@/components/ui';
import { fmtBRL } from '@/shared/money';
import { demoTokenize, cardBrand, BRAND_LABEL, cardDigits, type PayMethod } from '@/shared/payments';
import type { Proposal } from '@/lib/types';

const ICON: Record<PayMethod, typeof CreditCard> = { cartao: CreditCard, boleto: Barcode, pix: QrCode };
const HINT: Record<PayMethod, string> = {
  cartao: 'Parcelado de uma vez no cartão: você paga só a parcela mensal na fatura. Usa o limite do valor total.',
  boleto: 'Boleto mensal enviado antes de cada vencimento.',
  pix: 'QR Code gerado a cada mês, com confirmação automática.',
};
type Pay = NonNullable<NonNullable<Proposal['sensitive']>['payment']>;
const fmtDate = (d: string | null) => (d ? new Date(d.slice(0, 10) + 'T12:00:00').toLocaleDateString('pt-BR') : '—');

/** Adesão: cobrança única e independente das mensalidades (PIX, boleto ou cartão à vista). */
export function AdhesionPicker({ pay, value, onChange, error }: { pay: Pay; value: PayMethod | null; onChange: (m: PayMethod) => void; error?: string }) {
  const amount = pay.options[0]?.adhesion ?? null;
  return (
    <div>
      <div role="radiogroup" aria-label="Forma de pagamento da adesão" className="grid gap-2 sm:grid-cols-3">
        {pay.adhesion_options.map((o) => {
          const I = ICON[o.method]; const on = value === o.method;
          return (
            <button key={o.method} type="button" role="radio" aria-checked={on} onClick={() => onChange(o.method)}
              className={cx('focus-ring flex items-center gap-3 rounded-2xl border p-3 text-left text-sm transition', on ? 'border-gold-500 bg-gold-500/10' : 'border-white/10 bg-ink-900 hover:border-white/25')}>
              <I className={cx('size-5 shrink-0', on ? 'text-gold-300' : 'text-gold-400')} /><span className="font-semibold">{o.label}</span>
            </button>
          );
        })}
      </div>
      <p className="mt-2 text-xs text-ink-400">Adesão {amount != null ? <b className="text-ink-100">{fmtBRL(amount)}</b> : null}, paga uma vez, antes das mensalidades.</p>
      {error && <p className="text-xs text-red-400">{error}</p>}
    </div>
  );
}

/** Mensalidades: os valores mostrados são os finais de cada forma; no cartão, parcelas e limite necessário. */
export function PaymentMethodPicker({ pay, value, onChange, error }: { pay: Pay; value: PayMethod | null; onChange: (m: PayMethod) => void; error?: string }) {
  return (
    <div role="radiogroup" aria-label="Forma de pagamento das mensalidades" className="grid gap-3">
      {pay.options.map((o) => {
        const I = ICON[o.method]; const on = value === o.method;
        const blocked = o.method === 'cartao' && pay.online && o.plan && !o.plan.ok;
        return (
          <button key={o.method} type="button" role="radio" aria-checked={on} disabled={!!blocked} onClick={() => onChange(o.method)}
            className={cx('focus-ring flex items-center gap-4 rounded-2xl border p-4 text-left transition disabled:opacity-50', on ? 'border-gold-500 bg-gold-500/10' : 'border-white/10 bg-ink-900 hover:border-white/25')}>
            <span className={cx('flex size-11 shrink-0 items-center justify-center rounded-xl', on ? 'bg-gold-500 text-black' : 'bg-white/5 text-gold-400')}><I className="size-5" /></span>
            <span className="min-w-0 flex-1">
              <span className="flex flex-wrap items-center gap-2 font-semibold">{o.label}{o.preferred && <Badge tone="gold">Recomendado</Badge>}</span>
              <span className="block text-xs text-ink-300">{blocked ? o.plan!.reason : HINT[o.method]}</span>
              {o.method === 'cartao' && o.plan && !blocked && <span className="mt-1 block text-xs text-ink-200">{o.plan.installments}x de {fmtBRL(o.plan.installment_cents)} · limite necessário {fmtBRL(o.plan.limit_cents)}</span>}
            </span>
            <span className="text-right">
              <span className="block text-lg font-bold">{o.monthly != null ? fmtBRL(o.monthly) : '—'}<span className="text-xs font-normal text-ink-300">/mês</span></span>
              <span className="block text-xs text-ink-400">{o.method === 'cartao' ? 'em parcelas na fatura' : '1ª grátis'}</span>
            </span>
          </button>
        );
      })}
      {error && <p className="text-xs text-red-400">{error}</p>}
    </div>
  );
}

function CardForm({ submitLabel, busy, onToken }: { submitLabel: string; busy: boolean; onToken: (t: ReturnType<typeof demoTokenize>) => void }) {
  const toast = useToast();
  const [c, setC] = useState({ number: '', holder: '', exp: '', cvv: '' });
  const brand = cardBrand(c.number);
  const go = () => {
    const [mm, yy] = c.exp.split('/').map((x) => Number(x));
    try {
      // O número e o código de segurança ficam neste aparelho: só o token segue para o servidor.
      const t = demoTokenize({ number: c.number, holder: c.holder, exp_month: mm, exp_year: yy, cvv: c.cvv });
      setC({ number: '', holder: c.holder, exp: '', cvv: '' });
      onToken(t);
    } catch (e: any) { toast('error', e.message); }
  };
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <Field label="Número do cartão" className="sm:col-span-2" hint={c.number.length > 5 ? BRAND_LABEL[brand] : undefined}>
        <Input inputMode="numeric" autoComplete="cc-number" value={cardDigits(c.number).replace(/(\d{4})(?=\d)/g, '$1 ')} maxLength={23} onChange={(e) => setC({ ...c, number: cardDigits(e.target.value).slice(0, 19) })} placeholder="0000 0000 0000 0000" />
      </Field>
      <Field label="Nome impresso no cartão" className="sm:col-span-2"><Input autoComplete="cc-name" value={c.holder} onChange={(e) => setC({ ...c, holder: e.target.value.toUpperCase() })} /></Field>
      <Field label="Validade"><Input inputMode="numeric" autoComplete="cc-exp" placeholder="MM/AA" value={c.exp} onChange={(e) => { const d = cardDigits(e.target.value).slice(0, 4); setC({ ...c, exp: d.length > 2 ? `${d.slice(0, 2)}/${d.slice(2)}` : d }); }} /></Field>
      <Field label="Código de segurança"><Input inputMode="numeric" autoComplete="cc-csc" type="password" maxLength={4} value={c.cvv} onChange={(e) => setC({ ...c, cvv: cardDigits(e.target.value).slice(0, 4) })} /></Field>
      <Button size="lg" className="sm:col-span-2" loading={busy} onClick={go} icon={<Lock className="size-4" />}>{submitLabel}</Button>
      <p className="flex items-start gap-2 text-xs text-ink-400 sm:col-span-2"><ShieldCheck className="mt-0.5 size-4 shrink-0 text-gold-400" /> Os dados do cartão são transformados em um código seguro (token) pelo provedor de pagamento. Não guardamos o número completo nem o código de segurança.</p>
    </div>
  );
}

/** Adesão no cartão à vista (cobrança única, independente das mensalidades). */
export function CardPayment({ p, token, verify, onDone }: { p: Proposal; token: string; verify: string; onDone: () => void }) {
  const toast = useToast(); const [busy, setBusy] = useState(false); const [err, setErr] = useState<string | null>(null);
  const pay = p.sensitive?.payments.find((x) => x.kind === 'adhesion'); const info = p.sensitive?.payment;
  if (!pay || !info) return null;
  const submit = async (card: ReturnType<typeof demoTokenize>) => {
    setBusy(true); setErr(null);
    try { await api(`proposal/${token}`, { body: { action: 'card_authorize', verify, card } }); toast('success', 'Adesão paga!'); onDone(); }
    catch (e: any) { setErr(e.message); } finally { setBusy(false); }
  };
  return (
    <Card className="p-5 sm:p-6">
      <p className="font-semibold">Pagamento da adesão — cartão de crédito à vista</p>
      <MonthlyNext info={info} />
      <dl className="mt-4 grid gap-2 rounded-2xl bg-ink-850 p-4 text-sm sm:grid-cols-2">
        <div><dt className="text-ink-400">Agora: adesão (à vista)</dt><dd className="text-xl font-bold text-gold-400">{fmtBRL(pay.amount_cents)}</dd></div>
        <div><dt className="text-ink-400">1ª mensalidade</dt><dd className="text-xl font-bold text-emerald-300">Grátis</dd></div>
      </dl>
      {(err || pay.last_attempt_status === 'declined') && <Notice tone="error" className="mt-4" title="Pagamento não aprovado">{err ?? `${pay.last_attempt_reason ?? "Pagamento não autorizado"}. Confira os dados ou use outro cartão.`}</Notice>}
      {!info.online && <Notice tone="warn" className="mt-4" title="Pagamento online ainda não disponível">Nossa equipe vai combinar o pagamento pelo WhatsApp.</Notice>}
      {info.online && <div className="mt-5"><CardForm submitLabel={`Pagar adesão de ${fmtBRL(pay.amount_cents)}`} busy={busy} onToken={submit} /></div>}
    </Card>
  );
}

/** Lembrete da forma das mensalidades, mostrado no pagamento da adesão. */
function MonthlyNext({ info }: { info: Pay }) {
  if (!info.selected) return null;
  const o = info.card_plan_offer;
  return <p className="mt-1 text-xs text-ink-400">Mensalidades: {info.selected === 'cartao' ? `cartão parcelado${o ? ` (${o.installments}x de ${fmtBRL(o.installment_cents)})` : ''}, autorizado logo após a adesão` : info.selected === 'boleto' ? 'boleto' : 'PIX'}.</p>;
}

/**
 * Mensalidades no cartão parcelado, depois da adesão confirmada: uma compra única com o valor integral das mensalidades pagas.
 * Mostra parcelas, valor e limite necessário antes da autorização. Sem limite: outro cartão, ou boleto/PIX.
 */
export function CardPlanAuthorize({ p, token, verify, onDone }: { p: Proposal; token: string; verify: string; onDone: () => void }) {
  const toast = useToast(); const [busy, setBusy] = useState(false); const [err, setErr] = useState<string | null>(null);
  const [other, setOther] = useState(false); const [alt, setAlt] = useState<null | 'pix' | 'boleto'>(null); const [day, setDay] = useState<number | null>(null);
  const info = p.sensitive?.payment; const o = info?.card_plan_offer;
  if (!info || !o) return null;
  const optOf = (m: PayMethod) => info.options.find((x) => x.method === m);
  const authorize = async (card: ReturnType<typeof demoTokenize> | null) => {
    setBusy(true); setErr(null);
    try { await api(`proposal/${token}`, { body: { action: 'card_plan_authorize', verify, ...(card ? { card } : { use_saved: true }) } }); toast('success', 'Mensalidades autorizadas no cartão. Instalação liberada!'); onDone(); }
    catch (e: any) { setErr(e.message); } finally { setBusy(false); }
  };
  const switchTo = async () => {
    if (!alt) return; const m = optOf(alt);
    if (alt === 'boleto' && !day) return toast('error', 'Escolha o dia de vencimento do boleto');
    setBusy(true);
    try { await api(`proposal/${token}`, { body: { action: 'method_change', verify, method: alt, due_day: day, confirm_monthly: m?.monthly } }); toast('success', `Mensalidades por ${alt === 'pix' ? 'PIX' : 'boleto'}. Instalação liberada!`); onDone(); }
    catch (e: any) { toast('error', e.message); } finally { setBusy(false); }
  };
  const days = [1, 5, 10, 15, 20, 25, 30];
  return (
    <Card className="p-5 sm:p-6">
      <p className="flex items-center gap-2 font-semibold"><CheckCircle2 className="size-5 text-emerald-400" /> Adesão confirmada. Agora, as mensalidades no cartão</p>
      <dl className="mt-4 grid gap-2 rounded-2xl bg-ink-850 p-4 text-sm sm:grid-cols-3">
        <div><dt className="text-ink-400">Parcelas na fatura</dt><dd className="text-xl font-bold text-gold-400">{o.installments}x de {fmtBRL(o.installment_cents)}</dd></div>
        <div><dt className="text-ink-400">Limite necessário no cartão</dt><dd className="text-xl font-bold">{fmtBRL(o.limit_cents)}</dd></div>
        <div><dt className="text-ink-400">1ª mensalidade</dt><dd className="text-xl font-bold text-emerald-300">Grátis</dd></div>
      </dl>
      <ul className="mt-3 space-y-1 text-xs text-ink-300">
        <li>• O valor total das {o.installments} mensalidades pagas é autorizado de uma vez e ocupa o limite do cartão; você paga só a parcela mensal na fatura.</li>
        <li>• A adesão e a 1ª mensalidade (grátis) não entram no parcelamento. Não há outras cobranças mensais no cartão.</li>
        <li>• A data da 1ª parcela na fatura segue as regras do seu cartão{info.provider?.first_installment_days ? ` (na simulação: cerca de ${info.provider.first_installment_days} dias após a autorização)` : ''}.</li>
      </ul>
      {(err || info.card_plan_last) && <Notice tone="error" className="mt-4" title="Parcelamento não autorizado">{err ?? `${info.card_plan_last?.reason ?? 'Não autorizado'}. Tente outro cartão ou escolha boleto ou PIX.`}</Notice>}
      {!info.online ? <Notice tone="warn" className="mt-4" title="Pagamento online ainda não disponível">Nossa equipe vai combinar com você pelo WhatsApp.</Notice> : (
        <div className="mt-5 space-y-4">
          {info.card && !other && <div className="flex flex-wrap gap-2">
            <Button size="lg" loading={busy} onClick={() => authorize(null)} icon={<Lock className="size-4" />}>Autorizar {o.installments}x no {BRAND_LABEL[info.card.brand] ?? 'cartão'} final {info.card.last4}</Button>
            <Button size="lg" variant="dark" onClick={() => setOther(true)}>Usar outro cartão</Button>
          </div>}
          {(!info.card || other) && <CardForm submitLabel={`Autorizar ${o.installments}x de ${fmtBRL(o.installment_cents)}`} busy={busy} onToken={authorize} />}
          <div className="rounded-2xl border border-white/10 p-4">
            <p className="text-sm font-semibold">Prefere não usar o cartão nas mensalidades?</p>
            <div className="mt-2 flex flex-wrap gap-2">
              {(['pix', 'boleto'] as const).filter((m) => optOf(m)).map((m) => <Button key={m} size="sm" variant={alt === m ? 'gold' : 'dark'} onClick={() => setAlt(m)}>{m === 'pix' ? 'PIX' : 'Boleto'} · {fmtBRL(optOf(m)!.monthly ?? 0)}/mês</Button>)}
            </div>
            {alt === 'boleto' && <div className="mt-3 flex flex-wrap gap-2" role="radiogroup" aria-label="Dia de vencimento do boleto">{days.map((d) => <button key={d} type="button" role="radio" aria-checked={day === d} onClick={() => setDay(d)} className={cx('rounded-lg border px-3 py-1.5 text-sm', day === d ? 'border-gold-500 bg-gold-500/10' : 'border-white/10')}>Dia {d}</button>)}</div>}
            {alt && <div className="mt-3"><p className="text-xs text-ink-400">Nova mensalidade: <b className="text-ink-100">{fmtBRL(optOf(alt)!.monthly ?? 0)}</b> por {alt === 'pix' ? 'PIX' : 'boleto'}, 1ª grátis. A alteração fica registrada no seu contrato.</p>
              <Button className="mt-2" variant="dark" loading={busy} onClick={switchTo}>Confirmar mensalidades por {alt === 'pix' ? 'PIX' : 'boleto'}</Button></div>}
          </div>
        </div>
      )}
    </Card>
  );
}

type PayRow = NonNullable<Proposal['sensitive']>['payments'][number];
async function docPdf(kind: 'boleto' | 'recibo', pay: PayRow, p: Proposal) {
  const { boletoPdf, receiptPdf, shareOrDownload } = await import('@/lib/pdf');
  const payer = { name: p.sensitive?.customer?.name ?? p.quote.contact_name ?? '', document: p.sensitive?.customer?.document ?? null };
  const doc = kind === 'boleto' ? await boletoPdf(p.company, pay, payer, p.quote.code) : await receiptPdf(p.company, pay, payer, p.quote.code);
  await shareOrDownload(doc, `${kind === 'boleto' ? 'Boleto' : 'Comprovante'}-${p.quote.code}-${pay.kind === 'adhesion' ? 'adesao' : `m${pay.installment}`}.pdf`);
}
function PixBox({ pay, token, verify, onDone }: { pay: PayRow; token: string; verify: string; onDone: () => void }) {
  const toast = useToast(); const [qr, setQr] = useState<string | null>(null); const [busy, setBusy] = useState(false);
  useEffect(() => { if (pay.pix_payload) QRCode.toDataURL(pay.pix_payload, { margin: 1, width: 280 }).then(setQr); }, [pay.pix_payload]);
  const gen = async () => { setBusy(true); try { await api(`proposal/${token}`, { body: { action: 'pix_issue', verify, payment_id: pay.id } }); onDone(); } catch (e: any) { toast('error', e.message); } finally { setBusy(false); } };
  return (
    <div className="rounded-2xl border border-white/10 bg-ink-850 p-4">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div><p className="text-sm text-ink-300">{pay.kind === 'adhesion' ? 'Adesão' : `Mensalidade ${pay.installment}`} · vence {fmtDate(pay.due_date)}</p><p className="text-2xl font-bold text-gold-400">{fmtBRL(pay.amount_cents)}</p></div>
        {!pay.pix_payload && <Button size="sm" variant="dark" loading={busy} onClick={gen} icon={<QrCode className="size-4" />}>Gerar PIX</Button>}
      </div>
      {pay.pix_payload && <div className="mt-3 flex flex-wrap items-center gap-3">
        {qr && <img src={qr} alt="QR Code PIX" className="size-28 rounded-lg bg-white p-1" />}
        <div className="min-w-0 flex-1"><p className="mb-1.5 text-xs text-ink-400">PIX Copia e Cola · confirmação automática</p>
          <div className="flex gap-2"><code className="block min-w-0 flex-1 truncate rounded-xl border border-white/10 bg-ink-900 px-3 py-3 text-xs">{pay.pix_payload}</code>
            <Button variant="dark" onClick={() => { navigator.clipboard.writeText(pay.pix_payload!); toast('success', 'Código PIX copiado!'); }} icon={<Copy className="size-4" />}>Copiar</Button></div></div>
      </div>}
    </div>
  );
}
function BoletoBox({ pay, token, verify, onDone, p }: { pay: PayRow; token: string; verify: string; onDone: () => void; p: Proposal }) {
  const toast = useToast(); const [busy, setBusy] = useState(false);
  const reissue = async () => {
    setBusy(true);
    try { await api(`proposal/${token}`, { body: { action: 'boleto_issue', verify, payment_id: pay.id } }); toast('success', pay.boleto_line ? 'Segunda via gerada.' : 'Boleto gerado.'); onDone(); }
    catch (e: any) { toast('error', e.message); } finally { setBusy(false); }
  };
  return (
    <div className="rounded-2xl border border-white/10 bg-ink-850 p-4">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div><p className="text-sm text-ink-300">{pay.kind === 'adhesion' ? 'Adesão' : `Mensalidade ${pay.installment}`} · vence {fmtDate(pay.due_date)}</p><p className="text-2xl font-bold text-gold-400">{fmtBRL(pay.amount_cents)}</p></div>
        <div className="flex gap-2">{pay.boleto_line && <Button size="sm" variant="dark" onClick={() => docPdf('boleto', pay, p)} icon={<FileDown className="size-4" />}>Boleto (PDF)</Button>}
          <Button size="sm" variant="dark" loading={busy} onClick={reissue} icon={<RefreshCw className="size-4" />}>{pay.boleto_line ? 'Segunda via' : 'Gerar boleto'}</Button></div>
      </div>
      {pay.boleto_line && (
        <div className="mt-3">
          <p className="mb-1.5 text-xs text-ink-400">Linha digitável</p>
          <div className="flex gap-2">
            <code className="block flex-1 truncate rounded-xl border border-white/10 bg-ink-900 px-3 py-3 font-mono text-xs text-ink-100">{pay.boleto_line}</code>
            <Button variant="dark" onClick={() => { navigator.clipboard.writeText(pay.boleto_line!.replace(/\D/g, '')); toast('success', 'Linha digitável copiada!'); }} icon={<Copy className="size-4" />}>Copiar</Button>
          </div>
        </div>
      )}
    </div>
  );
}

/** Pagamento por boleto: adesão agora; mensalidades com boleto emitido antes de cada vencimento. */
export function BoletoPayment({ p, token, verify, onDone }: { p: Proposal; token: string; verify: string; onDone: () => void }) {
  const pay = p.sensitive?.payments.find((x) => x.kind === 'adhesion'); const info = p.sensitive?.payment;
  if (!pay || !info) return null;
  return (
    <Card className="p-5 sm:p-6">
      <p className="font-semibold">Pagamento da adesão por boleto</p>
      {info.online ? <div className="mt-4"><BoletoBox p={p} pay={pay} token={token} verify={verify} onDone={onDone} /></div>
        : <Notice tone="warn" className="mt-4" title="Boleto online ainda não disponível">Nossa equipe vai enviar o boleto pelo WhatsApp.</Notice>}
      <p className="mt-3 text-xs text-ink-400">A confirmação do pagamento é automática e pode levar até 3 dias úteis após o pagamento. A 1ª mensalidade é grátis.</p>
      {p.sensitive?.payment && <MonthlyNext info={p.sensitive.payment} />}
    </Card>
  );
}

/** Depois da contratação: próxima cobrança, pagas e pendentes, cartão (atualização segura), boletos e PIX em aberto, comprovantes. */
export function BillingCenter({ p, token, verify, onDone }: { p: Proposal; token: string; verify: string; onDone: () => void }) {
  const [showPaid, setShowPaid] = useState(false);
  const info = p.sensitive?.payment; const list = p.sensitive?.payments ?? [];
  if (!info?.selected) return null;
  const today = new Date().toISOString().slice(0, 10);
  const monthly = list.filter((x) => x.kind === 'monthly');
  const open = monthly.filter((x) => x.status === 'awaiting').sort((a, b) => (a.due_date ?? '').localeCompare(b.due_date ?? ''));
  const next = open[0]; const late = open.filter((x) => x.due_date && x.due_date < today);
  const paid = list.filter((x) => x.status === 'approved');
  const openBoletos = open.filter((x) => x.method === 'boleto' && x.boleto_line);
  const openPix = open.filter((x) => x.method === 'pix' && (x.pix_payload || (x.due_date && x.due_date <= today)));
  const stat = (label: string, value: string, tone = '') => <div className="rounded-xl bg-ink-850 px-3 py-2.5"><p className="text-xs text-ink-400">{label}</p><p className={cx('font-semibold', tone)}>{value}</p></div>;
  return (
    <Card className="p-5 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-2"><p className="font-semibold">Minhas cobranças</p><Badge tone="gray">{PAY_SHORT_LABEL[info.selected]}</Badge></div>
      <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-4">
        {stat('Próxima cobrança', info.selected === 'cartao' && info.card_plan ? 'Parcela na fatura do cartão' : next ? `${fmtBRL(next.amount_cents)} · ${fmtDate(next.due_date)}` : monthly.length ? 'Nenhuma pendente' : 'Após a ativação')}
        {stat('Pagas', `${paid.length} · ${fmtBRL(paid.reduce((s, x) => s + x.amount_cents, 0))}`, 'text-emerald-300')}
        {stat('Pendentes', String(open.length))}
        {stat('Em atraso', late.length ? `${late.length} · ${fmtBRL(late.reduce((s, x) => s + x.amount_cents, 0))}` : 'Nenhuma', late.length ? 'text-red-300' : '')}
      </div>
      {info.selected === 'cartao' && info.card_plan && (
        <div className="mt-4 flex flex-wrap items-center gap-3 rounded-2xl bg-ink-850 p-4">
          <CreditCard className="size-6 text-gold-400" />
          <div className="flex-1"><p className="font-semibold">{info.card_plan.installments}x de {fmtBRL(info.card_plan.installment_cents)} no {BRAND_LABEL[info.card_plan.card_brand] ?? 'cartão'} final {info.card_plan.card_last4}</p>
            <p className="text-xs text-ink-400">Total autorizado {fmtBRL(info.card_plan.total_cents)} · você paga só a parcela mensal na fatura{info.card_plan.refunded_cents > 0 ? ` · estornado ${fmtBRL(info.card_plan.refunded_cents)}` : ''}</p></div>
          <Badge tone={info.card_plan.status === 'authorized' ? 'green' : 'gray'}><CheckCircle2 className="size-3.5" /> {info.card_plan.status === 'authorized' ? 'Autorizado' : info.card_plan.status === 'refunded' ? 'Estornado' : 'Estorno parcial'}</Badge>
        </div>
      )}
      {info.selected === 'pix' && (
        <div className="mt-4 grid gap-3">
          {openPix.length ? openPix.map((b) => <PixBox key={b.id} pay={b} token={token} verify={verify} onDone={onDone} />) : <p className="text-sm text-ink-300">Nenhum PIX em aberto. O QR Code de cada mês aparece aqui antes do vencimento.</p>}
        </div>
      )}
      {info.selected === 'boleto' && (
        <div className="mt-4 grid gap-3">
          {openBoletos.length ? openBoletos.map((b) => <BoletoBox key={b.id} p={p} pay={b} token={token} verify={verify} onDone={onDone} />) : <p className="text-sm text-ink-300">Nenhum boleto em aberto. Os próximos chegam antes de cada vencimento.</p>}
        </div>
      )}
      {paid.length > 0 && <div className="mt-4">
        <button type="button" onClick={() => setShowPaid(!showPaid)} className="text-sm text-gold-300 hover:text-gold-200">{showPaid ? 'Ocultar' : 'Ver'} pagamentos e comprovantes ({paid.length})</button>
        {showPaid && <ul className="mt-2 divide-y divide-white/5 text-sm">{paid.map((x) => <li key={x.id} className="flex items-center justify-between gap-2 py-2">
          <span>{x.kind === 'adhesion' ? 'Adesão' : `Mensalidade ${x.installment}`} · {fmtBRL(x.amount_cents)}</span>
          <Button size="sm" variant="ghost" onClick={() => docPdf('recibo', x, p)} icon={<FileDown className="size-4" />}>Comprovante</Button></li>)}</ul>}
      </div>}
    </Card>
  );
}
const PAY_SHORT_LABEL: Record<string, string> = { cartao: 'Cartão parcelado', boleto: 'Boleto', pix: 'PIX' };
