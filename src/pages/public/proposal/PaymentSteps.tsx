import { useState } from 'react';
import { CreditCard, Barcode, QrCode, Copy, ShieldCheck, Lock, RefreshCw, CheckCircle2, AlertTriangle } from 'lucide-react';
import { api } from '@/lib/api';
import { Button, Card, Field, Input, Notice, Badge, useToast, cx } from '@/components/ui';
import { fmtBRL } from '@/shared/money';
import { demoTokenize, cardBrand, BRAND_LABEL, cardDigits, type PayMethod } from '@/shared/payments';
import type { Proposal } from '@/lib/types';

const ICON: Record<PayMethod, typeof CreditCard> = { cartao: CreditCard, boleto: Barcode, pix: QrCode };
const HINT: Record<PayMethod, string> = {
  cartao: 'Cobrança automática todo mês. Não ocupa o limite do contrato inteiro.',
  boleto: 'Boleto mensal enviado antes de cada vencimento.',
  pix: 'Pagamento por PIX com envio do comprovante.',
};
type Pay = NonNullable<NonNullable<Proposal['sensitive']>['payment']>;
const fmtDate = (d: string | null) => (d ? new Date(d.slice(0, 10) + 'T12:00:00').toLocaleDateString('pt-BR') : '—');

/** Escolha da forma de pagamento: os valores mostrados são os finais de cada forma. */
export function PaymentMethodPicker({ pay, value, onChange, error }: { pay: Pay; value: PayMethod | null; onChange: (m: PayMethod) => void; error?: string }) {
  return (
    <div role="radiogroup" aria-label="Forma de pagamento" className="grid gap-3">
      {pay.options.map((o) => {
        const I = ICON[o.method]; const on = value === o.method;
        return (
          <button key={o.method} type="button" role="radio" aria-checked={on} onClick={() => onChange(o.method)}
            className={cx('focus-ring flex items-center gap-4 rounded-2xl border p-4 text-left transition', on ? 'border-gold-500 bg-gold-500/10' : 'border-white/10 bg-ink-900 hover:border-white/25')}>
            <span className={cx('flex size-11 shrink-0 items-center justify-center rounded-xl', on ? 'bg-gold-500 text-black' : 'bg-white/5 text-gold-400')}><I className="size-5" /></span>
            <span className="min-w-0 flex-1">
              <span className="flex flex-wrap items-center gap-2 font-semibold">{o.label}{o.preferred && <Badge tone="gold">Recomendado</Badge>}</span>
              <span className="block text-xs text-ink-300">{HINT[o.method]}</span>
            </span>
            <span className="text-right">
              <span className="block text-lg font-bold">{o.monthly != null ? fmtBRL(o.monthly) : '—'}<span className="text-xs font-normal text-ink-300">/mês</span></span>
              <span className="block text-xs text-ink-400">adesão {o.adhesion != null ? fmtBRL(o.adhesion) : '—'}</span>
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

/** Pagamento no cartão: autoriza a cobrança recorrente e paga a adesão. */
export function CardPayment({ p, token, verify, onDone }: { p: Proposal; token: string; verify: string; onDone: () => void }) {
  const toast = useToast(); const [busy, setBusy] = useState(false); const [err, setErr] = useState<string | null>(null);
  const pay = p.sensitive?.payments.find((x) => x.kind === 'adhesion'); const info = p.sensitive?.payment;
  const monthly = p.quote.selected_tier ? (p.pricing.tiers as any)[p.quote.selected_tier]?.monthly : null;
  if (!pay || !info) return null;
  const submit = async (card: ReturnType<typeof demoTokenize>) => {
    setBusy(true); setErr(null);
    try { await api(`proposal/${token}`, { body: { action: 'card_authorize', verify, card } }); toast('success', 'Pagamento aprovado! Cartão cadastrado para as mensalidades.'); onDone(); }
    catch (e: any) { setErr(e.message); } finally { setBusy(false); }
  };
  return (
    <Card className="p-5 sm:p-6">
      <p className="font-semibold">Pagamento no cartão de crédito</p>
      <dl className="mt-4 grid gap-2 rounded-2xl bg-ink-850 p-4 text-sm sm:grid-cols-3">
        <div><dt className="text-ink-400">Agora: adesão</dt><dd className="text-xl font-bold text-gold-400">{fmtBRL(pay.amount_cents)}</dd></div>
        <div><dt className="text-ink-400">1ª mensalidade</dt><dd className="text-xl font-bold text-emerald-300">Grátis</dd></div>
        <div><dt className="text-ink-400">Depois, todo mês</dt><dd className="text-xl font-bold">{monthly != null ? fmtBRL(monthly) : '—'}</dd></div>
      </dl>
      <p className="mt-3 text-xs text-ink-400">As mensalidades são cobradas uma por vez, no vencimento de cada veículo ativado. Nada é cobrado antecipadamente.</p>
      {(err || pay.last_attempt_status === 'declined') && <Notice tone="error" className="mt-4" title="Pagamento não aprovado">{err ?? `${pay.last_attempt_reason ?? "Pagamento não autorizado"}. Confira os dados ou use outro cartão.`}</Notice>}
      {!info.online && <Notice tone="warn" className="mt-4" title="Pagamento online ainda não disponível">Nossa equipe vai combinar o pagamento pelo WhatsApp.</Notice>}
      {info.online && <div className="mt-5"><CardForm submitLabel={`Pagar adesão de ${fmtBRL(pay.amount_cents)}`} busy={busy} onToken={submit} /></div>}
    </Card>
  );
}

function BoletoBox({ pay, token, verify, onDone }: { pay: NonNullable<Proposal['sensitive']>['payments'][number]; token: string; verify: string; onDone: () => void }) {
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
        <Button size="sm" variant="dark" loading={busy} onClick={reissue} icon={<RefreshCw className="size-4" />}>{pay.boleto_line ? 'Segunda via' : 'Gerar boleto'}</Button>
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
      {info.online ? <div className="mt-4"><BoletoBox pay={pay} token={token} verify={verify} onDone={onDone} /></div>
        : <Notice tone="warn" className="mt-4" title="Boleto online ainda não disponível">Nossa equipe vai enviar o boleto pelo WhatsApp.</Notice>}
      <p className="mt-3 text-xs text-ink-400">A confirmação do pagamento é automática e pode levar até 3 dias úteis após o pagamento. A 1ª mensalidade é grátis; as próximas chegam por boleto antes de cada vencimento.</p>
    </Card>
  );
}

/** Depois da contratação: cartão cadastrado (atualização segura) e boletos em aberto (2ª via). */
export function BillingCenter({ p, token, verify, onDone }: { p: Proposal; token: string; verify: string; onDone: () => void }) {
  const toast = useToast(); const [edit, setEdit] = useState(false); const [busy, setBusy] = useState(false);
  const info = p.sensitive?.payment; const list = p.sensitive?.payments ?? [];
  if (!info?.selected || info.selected === 'pix') return null;
  const declined = list.filter((x) => x.kind === 'monthly' && x.status === 'awaiting' && x.last_attempt_status === 'declined');
  const openBoletos = list.filter((x) => x.method === 'boleto' && x.status === 'awaiting' && x.kind === 'monthly' && x.boleto_line);
  const updateCard = async (card: ReturnType<typeof demoTokenize>) => {
    setBusy(true);
    try {
      const r = await api<{ retried: number; approved: number; declined: number }>(`proposal/${token}`, { body: { action: 'card_update', verify, card } });
      toast(r.declined ? 'error' : 'success', r.retried ? `Cartão atualizado. ${r.approved} cobrança(s) aprovada(s)${r.declined ? `, ${r.declined} recusada(s)` : ''}.` : 'Cartão atualizado.');
      setEdit(false); onDone();
    } catch (e: any) { toast('error', e.message); } finally { setBusy(false); }
  };
  return (
    <Card className="p-5 sm:p-6">
      <p className="font-semibold">Minhas cobranças</p>
      {info.selected === 'cartao' && info.card && (
        <div className="mt-4">
          <div className="flex flex-wrap items-center gap-3 rounded-2xl bg-ink-850 p-4">
            <CreditCard className="size-6 text-gold-400" />
            <div className="flex-1"><p className="font-semibold">{BRAND_LABEL[info.card.brand] ?? 'Cartão'} final {info.card.last4}</p><p className="text-xs text-ink-400">Validade {info.card.exp} · cobrança automática mensal</p></div>
            {info.card.status === 'active' ? <Badge tone="green"><CheckCircle2 className="size-3.5" /> Ativo</Badge> : <Badge tone="red"><AlertTriangle className="size-3.5" /> Atualize o cartão</Badge>}
            <Button size="sm" variant="dark" onClick={() => setEdit(!edit)}>{edit ? 'Cancelar' : 'Trocar cartão'}</Button>
          </div>
          {declined.length > 0 && <Notice tone="error" className="mt-3" title="Cobrança recusada">{declined.length} mensalidade(s) não aprovada(s) no cartão ({fmtBRL(declined.reduce((s, x) => s + x.amount_cents, 0))}). Atualize o cartão para tentar de novo agora.</Notice>}
          {edit && <div className="mt-4"><CardForm submitLabel="Salvar novo cartão" busy={busy} onToken={updateCard} /></div>}
        </div>
      )}
      {info.selected === 'boleto' && (
        <div className="mt-4 grid gap-3">
          {openBoletos.length ? openBoletos.map((b) => <BoletoBox key={b.id} pay={b} token={token} verify={verify} onDone={onDone} />) : <p className="text-sm text-ink-300">Nenhum boleto em aberto. Os próximos chegam antes de cada vencimento.</p>}
        </div>
      )}
    </Card>
  );
}
