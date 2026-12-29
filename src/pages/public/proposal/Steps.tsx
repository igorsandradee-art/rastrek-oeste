import { useEffect, useMemo, useState } from 'react';
import { motion } from 'framer-motion';
import QRCode from 'qrcode';
import { ShieldCheck, Copy, Upload, FileText, CheckCircle2, Clock, Download, MapPin, CalendarClock, Car } from 'lucide-react';
import { api } from '@/lib/api';
import { Button, Field, Input, Card, Notice, Checkbox, useToast, cx } from '@/components/ui';
import { maskDoc, maskPhone, onlyDigits, isCPF, isCNPJ, isEmail, normalizePhone, isPlate } from '@/shared/validators';
import { buildPixPayload, normalizePixKey } from '@/shared/pix';
import { sha256Hex } from '@/shared/contract';
import { fmtBRL } from '@/shared/money';
import { firstChargeDate } from '@/shared/billing';
import { PAY_LABEL, PAY_SHORT, ADHESION_LABEL, paymentTermsText, needsDueDay, type PayMethod } from '@/shared/payments';
import { PaymentMethodPicker, AdhesionPicker } from './PaymentSteps';
import type { Proposal } from '@/lib/types';

export const verifyKey = (t: string) => `rk_v_${t}`;

export function VerifyGate({ token, hint, onVerified }: { token: string; hint?: string; onVerified: () => void }) {
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const toast = useToast();
  const submit = async () => {
    setBusy(true);
    try {
      await api(`proposal/${token}`, { body: { action: 'verify', verify: code } });
      sessionStorage.setItem(verifyKey(token), code);
      onVerified();
    } catch (e: any) { toast('error', e.message); } finally { setBusy(false); }
  };
  return (
    <Card className="p-6">
      <div className="flex items-start gap-4">
        <span className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-gold-500/15 text-gold-400"><ShieldCheck className="size-6" /></span>
        <div className="flex-1">
          <p className="font-semibold">Confirme sua identidade</p>
          <p className="mt-1 text-sm text-ink-300">Para proteger seus dados, digite os <b>4 últimos dígitos</b> do WhatsApp informado no orçamento{hint ? ` (${hint})` : ''}.</p>
          <div className="mt-4 flex gap-2">
            <Input inputMode="numeric" maxLength={4} value={code} onChange={(e) => setCode(onlyDigits(e.target.value).slice(0, 4))} placeholder="0000" className="w-28 text-center text-lg tracking-[0.4em]" onKeyDown={(e) => e.key === 'Enter' && code.length === 4 && submit()} />
            <Button disabled={code.length !== 4} loading={busy} onClick={submit}>Confirmar</Button>
          </div>
        </div>
      </div>
    </Card>
  );
}

const UF = 'AC AL AP AM BA CE DF ES GO MA MT MS MG PA PB PR PE PI RJ RN RS RO RR SC SP SE TO'.split(' ');

const DUE_DAYS = [1, 5, 10, 15, 20, 25, 30];
const sel = 'focus-ring h-12 w-full rounded-xl border border-white/10 bg-ink-850 px-3 text-white';
export function ContractDataForm({ p, token, verify, onDone, onPhase }: { p: Proposal; token: string; verify: string; onDone: () => void; onPhase?: (ph: 'dados' | 'pagamento') => void }) {
  const toast = useToast();
  const c = p.sensitive?.customer;
  const draftKey = `rk_draft_${token}`;
  const [pt, setPt] = useState<'pf' | 'pj'>(c?.person_type ?? (p.quote.customer_type === 'pf' ? 'pf' : 'pj'));
  const pj = pt === 'pj';
  const [f, setF] = useState(() => {
    const base = {
      name: c?.name ?? (p.quote.customer_type !== 'pf' ? p.quote.company_name ?? '' : p.quote.contact_name), trade_name: c?.trade_name ?? p.quote.trade_name ?? '', document: c?.document ?? '',
      responsible_name: c?.responsible_name ?? p.quote.responsible_name ?? p.quote.contact_name ?? '', responsible_document: c?.responsible_document ?? '',
      birth_date: c?.birth_date ?? '', gender: c?.gender ?? '', country: c?.country ?? 'BR', landline: c?.landline ?? '',
      email: c?.email ?? '', phone: c?.phone ?? p.sensitive?.quote_phone ?? '', address_zip: c?.address_zip ?? '', address_street: c?.address_street ?? '', address_number: c?.address_number ?? '',
      address_complement: c?.address_complement ?? '', address_district: c?.address_district ?? '', address_city: c?.address_city ?? p.quote.city ?? '', address_state: c?.address_state ?? 'BA',
    };
    // Retomada: rascunho salvo neste aparelho (sem documentos sensíveis além do que o próprio cliente digitou).
    try { const d = JSON.parse(localStorage.getItem(draftKey) || 'null'); if (d && !c) return { ...base, ...d }; } catch { /* sem rascunho */ }
    return base;
  });
  useEffect(() => { try { localStorage.setItem(draftKey, JSON.stringify(f)); } catch { /* armazenamento indisponível */ } }, [f, draftKey]);
  const [err, setErr] = useState<Record<string, string>>({});
  const [dueDay, setDueDay] = useState<number | null>(p.sensitive?.due_day ?? null);
  const pay = p.sensitive?.payment;
  const [method, setMethod] = useState<PayMethod | null>(pay?.selected ?? pay?.options.find((o) => o.preferred && !(o.method === 'cartao' && pay.online && o.plan && !o.plan.ok))?.method ?? null);
  const [adMethod, setAdMethod] = useState<PayMethod | null>(pay?.adhesion_method ?? 'pix');
  const [phase, setPhaseState] = useState<'dados' | 'pagamento'>('dados');
  const setPhase = (ph: 'dados' | 'pagamento') => { setPhaseState(ph); onPhase?.(ph); window.scrollTo({ top: 0, behavior: 'smooth' }); };
  const chosen = pay?.options.find((o) => o.method === method) ?? null;
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setF({ ...f, [k]: e.target.value });
  const firstCharge = useMemo(() => (dueDay ? firstChargeDate(new Date().toISOString().slice(0, 10), dueDay) : null), [dueDay]);

  const lookupCep = async (cep: string) => {
    if (onlyDigits(cep).length !== 8) return;
    try {
      const r = await fetch(`https://viacep.com.br/ws/${onlyDigits(cep)}/json/`).then((x) => x.json());
      if (!r.erro) setF((s: typeof f) => ({ ...s, address_street: r.logradouro || s.address_street, address_district: r.bairro || s.address_district, address_city: r.localidade || s.address_city, address_state: r.uf || s.address_state }));
    } catch { /* preenchimento manual */ }
  };

  const submit = async () => {
    const e: Record<string, string> = {};
    if (f.name.trim().length < 3) e.name = 'Obrigatório';
    if (pj ? !isCNPJ(f.document) : !isCPF(f.document)) e.document = pj ? 'CNPJ inválido' : 'CPF inválido';
    if (pj && f.responsible_name.trim().length < 3) e.responsible_name = 'Obrigatório';
    if (pj && !isCPF(f.responsible_document)) e.responsible_document = 'CPF inválido';
    if (!pj) { const age = f.birth_date ? (Date.now() - new Date(f.birth_date + 'T12:00:00').getTime()) / 31557600000 : 0; if (!(age >= 18 && age <= 120)) e.birth_date = 'Contratante deve ter 18 anos ou mais'; }
    if (!isEmail(f.email)) e.email = 'E-mail inválido';
    if (!normalizePhone(f.phone)) e.phone = 'Celular inválido';
    if (f.landline && !(onlyDigits(f.landline).length >= 10)) e.landline = 'Telefone inválido';
    if (onlyDigits(f.address_zip).length !== 8) e.address_zip = 'CEP inválido';
    for (const k of ['address_street', 'address_number', 'address_district', 'address_city'] as const) if (!f[k].trim()) e[k] = 'Obrigatório';
    setErr(e);
    if (Object.keys(e).length) { toast('error', 'Revise os campos destacados.'); setPhase('dados'); return; }
    if (phase === 'dados') { setPhase('pagamento'); return; }
    if (!method) e.method = 'Escolha a forma de pagamento das mensalidades';
    if (!adMethod) e.adhesion = 'Escolha a forma de pagamento da adesão';
    if (needsDueDay(method) && !dueDay) e.due_day = 'Escolha o dia';
    setErr(e);
    if (Object.keys(e).length) { toast('error', e.method || e.adhesion ? 'Escolha as formas de pagamento.' : 'Escolha o dia de vencimento do boleto.'); return; }
    setBusy(true);
    try {
      await api(`proposal/${token}`, { body: { action: 'submit_contract_data', verify, due_day: needsDueDay(method) ? dueDay : null, payment_method: method, adhesion_method: adMethod, person_type: pt, person: { ...f, document: onlyDigits(f.document), responsible_document: onlyDigits(f.responsible_document),
        phone: onlyDigits(f.phone), landline: onlyDigits(f.landline), address_zip: onlyDigits(f.address_zip), gender: f.gender || null, birth_date: pj ? null : f.birth_date } } });
      try { localStorage.removeItem(draftKey); } catch { /* ok */ }
      toast('success', 'Dados enviados com sucesso!');
      onDone();
    } catch (x: any) { toast('error', x.message); } finally { setBusy(false); }
  };

  return (
    <div className="space-y-6">
      {phase === 'dados' && <Card className="p-5 sm:p-6">
        <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
          <p className="font-semibold">Cadastro do contratante</p>
          <div role="radiogroup" aria-label="Tipo de contratante" className="inline-flex rounded-xl border border-white/10 bg-ink-850 p-1 text-sm">
            {([['pf', 'Pessoa física'], ['pj', 'Empresa (CNPJ)']] as const).map(([v, l]) => (
              <button key={v} type="button" role="radio" aria-checked={pt === v} onClick={() => setPt(v)} className={cx('focus-ring rounded-lg px-3 py-1.5 font-medium transition', pt === v ? 'bg-gold-500 text-black' : 'text-ink-200 hover:text-white')}>{l}</button>
            ))}
          </div>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={pj ? 'Razão social' : 'Nome completo'} error={err.name}><Input value={f.name} onChange={set('name')} autoComplete={pj ? 'organization' : 'name'} /></Field>
          <Field label={pj ? 'CNPJ' : 'CPF'} error={err.document}><Input inputMode="numeric" value={maskDoc(f.document)} onChange={(e) => setF({ ...f, document: onlyDigits(e.target.value) })} /></Field>
          {pj && <Field label="Nome fantasia (opcional)"><Input value={f.trade_name} onChange={set('trade_name')} /></Field>}
          {pj && <Field label="Responsável legal" error={err.responsible_name}><Input value={f.responsible_name} onChange={set('responsible_name')} /></Field>}
          {pj && <Field label="CPF do responsável" error={err.responsible_document}><Input inputMode="numeric" value={maskDoc(f.responsible_document)} onChange={(e) => setF({ ...f, responsible_document: onlyDigits(e.target.value) })} /></Field>}
          {!pj && <Field label="Data de nascimento" error={err.birth_date}><Input type="date" value={f.birth_date} onChange={set('birth_date')} autoComplete="bday" /></Field>}
          {!pj && <Field label="Gênero (opcional)"><select value={f.gender} onChange={set('gender')} className={sel}><option value="">Prefiro não informar</option><option value="feminino">Feminino</option><option value="masculino">Masculino</option><option value="outro">Outro</option></select></Field>}
          <Field label="E-mail" error={err.email}><Input type="email" value={f.email} onChange={set('email')} autoComplete="email" /></Field>
          <Field label="Celular / WhatsApp" error={err.phone}><Input inputMode="tel" value={maskPhone(f.phone)} onChange={(e) => setF({ ...f, phone: onlyDigits(e.target.value) })} autoComplete="tel" /></Field>
          <Field label="Telefone fixo (opcional)" error={err.landline}><Input inputMode="tel" value={maskPhone(f.landline)} onChange={(e) => setF({ ...f, landline: onlyDigits(e.target.value) })} /></Field>
          <Field label="País"><select value={f.country} onChange={set('country')} className={sel}><option value="BR">Brasil</option></select></Field>
          <Field label="CEP" error={err.address_zip} hint="Endereço preenchido automaticamente."><Input inputMode="numeric" value={f.address_zip.replace(/^(\d{5})(\d)/, '$1-$2')} onChange={(e) => { const v = onlyDigits(e.target.value).slice(0, 8); setF({ ...f, address_zip: v }); lookupCep(v); }} autoComplete="postal-code" /></Field>
          <Field label="Endereço" error={err.address_street}><Input value={f.address_street} onChange={set('address_street')} /></Field>
          <Field label="Número" error={err.address_number}><Input value={f.address_number} onChange={set('address_number')} /></Field>
          <Field label="Complemento (opcional)"><Input value={f.address_complement} onChange={set('address_complement')} /></Field>
          <Field label="Bairro" error={err.address_district}><Input value={f.address_district} onChange={set('address_district')} /></Field>
          <div className="grid grid-cols-[1fr_90px] gap-3">
            <Field label="Cidade" error={err.address_city}><Input value={f.address_city} onChange={set('address_city')} /></Field>
            <Field label="UF"><select value={f.address_state} onChange={set('address_state')} className={sel}>{UF.map((u) => <option key={u}>{u}</option>)}</select></Field>
          </div>
        </div>
      </Card>}
      {phase === 'pagamento' && pay && <Card className="p-5 sm:p-6">
        <p className="font-semibold">1. Adesão</p>
        <p className="mt-1 mb-4 text-sm text-ink-300">Paga uma vez, logo após a assinatura. A forma da adesão não precisa ser a mesma das mensalidades.</p>
        <AdhesionPicker pay={pay} value={adMethod} onChange={(m) => { setAdMethod(m); setErr(({ adhesion: _a, ...r }) => r); }} error={err.adhesion} />
      </Card>}
      {phase === 'pagamento' && pay && <Card className="p-5 sm:p-6">
        <p className="font-semibold">2. Mensalidades</p>
        <p className="mt-1 mb-4 text-sm text-ink-300">Os valores já mostram o preço final de cada forma.</p>
        <PaymentMethodPicker pay={pay} value={method} onChange={(m) => { setMethod(m); setErr(({ method: _m, ...r }) => r); }} error={err.method} />
      </Card>}
      {phase === 'pagamento' && needsDueDay(method) && <Card className="p-5 sm:p-6">
        <p className="font-semibold">Dia de vencimento do boleto</p>
        <p className="mt-1 text-sm text-ink-300">A 1ª mensalidade de cada veículo é grátis.</p>
        <div className="mt-4 flex flex-wrap gap-2" role="radiogroup" aria-label="Dia de vencimento">
          {DUE_DAYS.map((d) => <button key={d} type="button" role="radio" aria-checked={dueDay === d} onClick={() => setDueDay(d)} className={cx('focus-ring h-11 min-w-14 rounded-xl border px-3 text-sm font-semibold transition', dueDay === d ? 'border-gold-500 bg-gold-500 text-black' : 'border-white/10 bg-ink-850 text-ink-100 hover:border-white/25')}>Dia {String(d).padStart(2, '0')}</button>)}
        </div>
        {err.due_day && <p className="mt-2 text-xs text-red-400">{err.due_day}</p>}
        {firstCharge && <p className="mt-3 text-sm text-ink-300">Se a instalação fosse hoje, a 1ª cobrança venceria em <span className="font-semibold text-white">{new Date(firstCharge + 'T12:00:00').toLocaleDateString('pt-BR')}</span>{dueDay === 30 ? ' (em meses mais curtos, no último dia do mês)' : ''}.</p>}
      </Card>}
      {phase === 'pagamento' && method === 'pix' && <p className="px-1 text-sm text-ink-300">Vencimento automático: todo mês, no dia da ativação de cada veículo. A 1ª mensalidade de cada veículo é grátis.</p>}
      {phase === 'pagamento' && method === 'cartao' && chosen?.plan && <p className="px-1 text-sm text-ink-300">Depois da adesão confirmada, você autoriza <b className="text-white">{chosen.plan.installments}x de {fmtBRL(chosen.plan.installment_cents)}</b> no cartão (limite necessário {fmtBRL(chosen.plan.limit_cents)}). A 1ª mensalidade é grátis e não entra no parcelamento.</p>}
      {phase === 'pagamento' && chosen && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-gold-500/30 bg-gold-500/[0.06] px-4 py-3 text-sm" aria-live="polite">
          <span className="text-ink-200">Adesão <b className="text-white">{chosen.adhesion != null ? fmtBRL(chosen.adhesion) : '—'}</b>{adMethod ? ` (${PAY_SHORT[adMethod]})` : ''} · mensalidades {PAY_SHORT[chosen.method]}: <b className="text-white">{chosen.monthly != null ? fmtBRL(chosen.monthly) : '—'}/mês</b> · 1ª grátis · {p.quote.term_months} meses</span>
        </div>
      )}
      <div className="flex gap-3">
        {phase === 'pagamento' && <Button size="lg" variant="dark" onClick={() => setPhase('dados')}>Voltar</Button>}
        <Button size="lg" className="flex-1" loading={busy} onClick={submit}>{phase === 'dados' ? 'Continuar para a forma de pagamento' : 'Conferir e assinar o contrato'}</Button>
      </div>
      <p className="text-center text-xs text-ink-400">Seu progresso fica salvo neste aparelho e no link individual da proposta.</p>
    </div>
  );
}

/** Resumo pré-contratual: condições e valores antes do aceite. */
export function PreContractSummary({ p }: { p: Proposal }) {
  const t = p.quote.selected_tier ? (p.pricing.tiers as any)[p.quote.selected_tier] : null;
  if (!t) return null;
  const sel = p.sensitive?.payment?.selected ?? null; const ad = p.sensitive?.payment?.adhesion_method ?? null; const n = Math.max(1, p.quote.term_months - 1);
  const rows: [string, string][] = [
    ['Plano', p.quote.selected_tier === 'premium' ? 'Premium + guincho' : p.quote.selected_tier === 'mixed' ? `Por veículo: ${t.premiumUnits ?? 0} Premium + guincho, ${p.pricing.totalVehicles - (t.premiumUnits ?? 0)} Essencial` : 'Essencial'], ['Prazo', `${p.quote.term_months} meses`],
    ['Adesão (paga após a assinatura)', `${fmtBRL(t.adhesion)}${ad ? ` · ${ADHESION_LABEL[ad]}` : ''}`],
    ['Mensalidades', `${fmtBRL(t.monthly)}/mês · ${sel ? PAY_LABEL[sel] : 'PIX'}`], ['1ª mensalidade', 'Grátis'],
    ...(sel === 'cartao' ? [['Parcelado no cartão', `${n}x de ${fmtBRL(t.monthly)}`], ['Limite necessário no cartão', fmtBRL(t.monthly * n)]] as [string, string][]
      : [['Vencimento', p.sensitive?.due_day ? `Todo dia ${String(p.sensitive.due_day).padStart(2, '0')}` : sel ? 'No dia da ativação de cada veículo' : '—']] as [string, string][]),
    ['Total do contrato', fmtBRL(t.contractTotal)],
  ];
  return (
    <Card className="p-5 sm:p-6">
      <p className="mb-3 font-semibold">Resumo das condições</p>
      <dl className="grid gap-x-6 gap-y-2 text-sm sm:grid-cols-2">{rows.map(([k, v]) => <div key={k} className="flex justify-between gap-3 border-b border-white/5 pb-2"><dt className="text-ink-300">{k}</dt><dd className="font-semibold text-white">{v}</dd></div>)}</dl>
      {p.sensitive?.payment?.selected && <p className="mt-3 text-xs text-ink-400">{paymentTermsText(p.sensitive.payment.selected, sel === 'cartao' ? null : p.sensitive?.due_day ?? null, p.quote.term_months, ad)}</p>}
    </Card>
  );
}

export function ContractAccept({ p, token, verify, onDone, onPdf }: { p: Proposal; token: string; verify: string; onDone: () => void; onPdf: () => void }) {
  const toast = useToast();
  const c = p.sensitive!.contract!;
  const [name, setName] = useState('');
  const [doc, setDoc] = useState('');
  const [agree, setAgree] = useState(false);
  const [busy, setBusy] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  const accept = async () => {
    setBusy(true);
    try {
      const localHash = await sha256Hex(c.rendered_body);
      await api(`proposal/${token}`, { body: { action: 'accept_contract', verify, name, document: onlyDigits(doc), agree, sha256: localHash } });
      toast('success', 'Contrato aceito! Agora é só pagar a adesão por PIX.');
      onDone();
    } catch (e: any) { toast('error', e.message); } finally { setBusy(false); }
  };
  return (
    <Card className="p-5 sm:p-6">
      <div className="mb-4 flex items-center justify-between gap-3">
        <p className="flex items-center gap-2 font-semibold"><FileText className="size-5 text-gold-400" /> Contrato — versão {c.template_version}</p>
        <Button size="sm" variant="outline" onClick={onPdf} icon={<Download className="size-4" />}>PDF</Button>
      </div>
      <div onScroll={(e) => { const t = e.currentTarget; if (t.scrollTop + t.clientHeight >= t.scrollHeight - 30) setScrolled(true); }}
        className="max-h-[50vh] overflow-y-auto whitespace-pre-wrap rounded-xl border border-white/5 bg-white p-5 font-serif text-[14px] leading-relaxed text-ink-900">{c.rendered_body}</div>
      {!scrolled && <p className="mt-2 text-xs text-ink-400">Role até o final do contrato para habilitar o aceite.</p>}
      <div className="mt-5 grid gap-4 sm:grid-cols-2">
        <Field label="Nome completo de quem aceita"><Input value={name} onChange={(e) => setName(e.target.value)} /></Field>
        <Field label="CPF/CNPJ do contratante ou CPF do responsável"><Input inputMode="numeric" value={maskDoc(doc)} onChange={(e) => setDoc(onlyDigits(e.target.value))} /></Field>
      </div>
      <Checkbox className="mt-4" checked={agree} onChange={setAgree}>Li integralmente e concordo com os termos do contrato acima. Declaro que as informações fornecidas são verdadeiras.</Checkbox>
      <Button size="lg" className="mt-5 w-full" disabled={!agree || !scrolled || name.trim().length < 3 || onlyDigits(doc).length < 11} loading={busy} onClick={accept}>Aceitar contrato eletronicamente</Button>
      <p className="mt-3 text-center text-xs text-ink-400">Registramos data, horário, versão do contrato e identificadores técnicos como evidência do aceite.</p>
    </Card>
  );
}

export function PixPayment({ p, token, verify, onDone }: { p: Proposal; token: string; verify: string; onDone: () => void }) {
  const toast = useToast();
  const pay = p.sensitive?.payments.find((x) => x.kind === 'adhesion');
  const pix = p.sensitive?.pix;
  const [qr, setQr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // Com provedor (cobrança gerada automaticamente): QR Code e Copia e Cola do provedor e baixa automática, sem comprovante.
  const auto = !!(p.sensitive?.payment?.online && pay?.pix_payload);
  useEffect(() => { if (!auto) return; const t = setInterval(onDone, 5000); return () => clearInterval(t); }, [auto]); // eslint-disable-line react-hooks/exhaustive-deps
  const payload = useMemo(() => (pay?.pix_payload ? pay.pix_payload : pix && pay ? buildPixPayload({ key: normalizePixKey(pix.key, pix.key_type), name: pix.beneficiary || p.company.name, city: pix.city || p.company.city || 'BRASIL', amountCents: pay.amount_cents, txid: pay.txid ?? undefined }) : null), [pix, pay, p.company]);
  useEffect(() => { if (payload) QRCode.toDataURL(payload, { margin: 1, width: 360, color: { dark: '#000000', light: '#ffffff' } }).then(setQr); }, [payload]);
  if (!pay) return null;
  const upload = async (file: File) => {
    if (!['application/pdf', 'image/jpeg', 'image/png'].includes(file.type)) { toast('error', 'Envie PDF, JPG ou PNG.'); return; }
    if (file.size > 5 * 1024 * 1024) { toast('error', 'O arquivo deve ter até 5 MB.'); return; }
    setBusy(true);
    try {
      const u = await api<{ token: string; path: string }>(`proposal/${token}`, { body: { action: 'proof_upload_url', verify, mime: file.type, size: file.size } });
      const { supabase } = await import('@/lib/supabase');
      const r = await supabase.storage.from('payment-proofs').uploadToSignedUrl(u.path, u.token, file, { contentType: file.type });
      if (r.error) throw new Error('Falha no envio do arquivo. Tente novamente.');
      await api(`proposal/${token}`, { body: { action: 'proof_confirm', verify, path: u.path } });
      toast('success', 'Comprovante enviado! Vamos conferir a entrada do valor.');
      onDone();
    } catch (e: any) { toast('error', e.message); } finally { setBusy(false); }
  };
  return (
    <Card className="p-5 sm:p-6">
      <p className="font-semibold">Pagamento da adesão via PIX</p>
      {pay.status === 'rejected' && <Notice tone="error" className="mt-4" title="Comprovante não aprovado">{pay.rejection_reason} Envie um novo comprovante.</Notice>}
      <div className="mt-5 grid gap-6 md:grid-cols-[220px_1fr] md:items-center">
        <div className="mx-auto w-full max-w-[220px] rounded-2xl bg-white p-3">
          {qr ? <img src={qr} alt="QR Code PIX" className="w-full" /> : <div className="aspect-square" />}
        </div>
        <div>
          <p className="text-sm text-ink-300">Valor exato</p>
          <p className="text-4xl font-bold text-gold-400">{fmtBRL(pay.amount_cents)}</p>
          {!auto && <p className="mt-1 text-sm text-ink-300">Beneficiário: <span className="text-white">{pix?.beneficiary}</span></p>}
          {pay.txid && <p className="text-sm text-ink-300">Identificador: <span className="font-mono text-white">{pay.txid}</span></p>}
          {payload ? (
            <div className="mt-4">
              <p className="mb-1.5 text-xs text-ink-400">PIX Copia e Cola</p>
              <div className="flex gap-2">
                <code className="block flex-1 truncate rounded-xl border border-white/10 bg-ink-850 px-3 py-3 text-xs text-ink-200">{payload}</code>
                <Button variant="dark" onClick={() => { navigator.clipboard.writeText(payload); toast('success', 'Código PIX copiado!'); }} icon={<Copy className="size-4" />}>Copiar</Button>
              </div>
            </div>
          ) : <Notice tone="warn" className="mt-4">A chave PIX ainda não foi configurada. Nossa equipe enviará os dados de pagamento pelo WhatsApp.</Notice>}
          {!auto && pix?.instructions && <p className="mt-3 text-sm text-ink-300">{pix.instructions}</p>}
        </div>
      </div>
      {auto ? <Notice tone="info" className="mt-6" title="Confirmação automática">Assim que o banco confirmar o PIX, esta página avança sozinha para o agendamento da instalação. Não é preciso enviar comprovante.</Notice> : <div className="mt-6 rounded-2xl border border-dashed border-white/15 p-5 text-center">
        <p className="text-sm text-ink-200">Após pagar, envie o comprovante (PDF, JPG ou PNG, até 5 MB).</p>
        <label className={cx('focus-ring mt-3 inline-flex h-12 cursor-pointer items-center gap-2 rounded-xl bg-gold-500 px-6 font-semibold text-black transition hover:bg-gold-400', busy && 'pointer-events-none opacity-60')}>
          <Upload className="size-4" /> {busy ? 'Enviando…' : 'Enviar comprovante'}
          <input type="file" accept="application/pdf,image/jpeg,image/png" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) upload(f); e.target.value = ''; }} />
        </label>
        <p className="mt-3 text-xs text-ink-400">O pagamento é confirmado somente após a conferência da entrada do valor em nossa conta.</p>
      </div>}
    </Card>
  );
}

const DOCS: [string, string][] = [['foto', 'Foto do veículo'], ['crlv', 'CRLV'], ['licenciamento', 'Licenciamento'], ['seguro', 'Apólice de seguro'], ['comprovante', 'Comprovante de compra (0 km)']];
/** Ficha individual de cada veículo — liberada após a aprovação do pagamento da adesão. */
export function VehicleRegistration({ p, token, verify, onDone }: { p: Proposal; token: string; verify: string; onDone: () => void }) {
  const list = (p.sensitive?.vehicles ?? []) as any[];
  const pending = list.filter((v) => v.status === 'pending_data').length;
  const [open, setOpen] = useState<string | null>(list.find((v) => v.status === 'pending_data')?.id ?? null);
  if (!list.length) return null;
  return (
    <Card className="p-5 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="flex items-center gap-2 font-semibold"><Car className="size-5 text-gold-400" /> Cadastro dos veículos</p>
        <span className={cx('rounded-full px-3 py-1 text-xs font-semibold', pending ? 'bg-gold-500/15 text-gold-300' : 'bg-emerald-500/15 text-emerald-300')}>{pending ? `${list.length - pending} de ${list.length} cadastrados` : 'Todos cadastrados'}</span>
      </div>
      <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-white/5"><div className="h-full rounded-full bg-gold-500 transition-all" style={{ width: `${((list.length - pending) / list.length) * 100}%` }} /></div>
      <ul className="mt-4 space-y-2">
        {list.map((v, i) => (
          <li key={v.id} className="rounded-xl border border-white/[0.07] bg-ink-850/60">
            <button type="button" onClick={() => setOpen(open === v.id ? null : v.id)} aria-expanded={open === v.id} className="focus-ring flex w-full items-center justify-between gap-3 rounded-xl px-4 py-3 text-left">
              <span className="min-w-0"><span className="block truncate text-sm font-semibold">{v.nickname || [v.brand_name, v.model_name].filter(Boolean).join(' ') || `Veículo ${i + 1}`}</span>
                <span className="block text-xs text-ink-400">{v.category_name} · {v.plate ?? (v.plate_missing_reason ? 'Sem placa' : 'Placa a informar')}</span></span>
              {v.status === 'pending_data' ? <span className="shrink-0 text-xs font-semibold text-gold-300">Preencher</span> : <CheckCircle2 className="size-5 shrink-0 text-emerald-400" />}
            </button>
            {open === v.id && <VehicleForm v={v} token={token} verify={verify} locked={v.status === 'active'} onSaved={() => { onDone(); const nx = list.find((x) => x.status === 'pending_data' && x.id !== v.id); setOpen(nx?.id ?? null); }} />}
          </li>
        ))}
      </ul>
      <p className="mt-3 text-xs text-ink-400">Arquivos ficam em armazenamento privado e são vistos apenas pela equipe Rastrek (PDF, JPG, PNG ou WEBP até 10 MB).</p>
    </Card>
  );
}
function VehicleForm({ v, token, verify, locked, onSaved }: { v: any; token: string; verify: string; locked: boolean; onSaved: () => void }) {
  const toast = useToast();
  const [f, setF] = useState({ brand_name: v.brand_name ?? '', model_name: v.model_name ?? '', year: String(v.year ?? ''), color: v.color ?? '', plate: v.plate ?? '',
    noPlate: !!v.plate_missing_reason, plate_missing_reason: v.plate_missing_reason ?? '', chassis: v.chassis ?? '', renavam: v.renavam ?? '', engine: v.engine ?? '', nickname: v.nickname ?? '' });
  const [busy, setBusy] = useState(false); const [up, setUp] = useState<string | null>(null);
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, [k]: k === 'plate' || k === 'chassis' ? e.target.value.toUpperCase() : e.target.value });
  const save = async () => {
    if (!f.noPlate && !isPlate(f.plate)) return toast('error', 'Placa inválida');
    if (f.noPlate && f.plate_missing_reason.trim().length < 5) return toast('error', 'Explique por que o veículo está sem placa');
    setBusy(true);
    try {
      await api(`proposal/${token}`, { body: { action: 'submit_vehicle', verify, vehicle_id: v.id, vehicle: { ...f, plate: f.noPlate ? '' : f.plate, plate_missing_reason: f.noPlate ? f.plate_missing_reason : null, year: Number(f.year) } } });
      toast('success', 'Veículo salvo!'); onSaved();
    } catch (e: any) { toast('error', e.message); } finally { setBusy(false); }
  };
  const upload = async (kind: string, file: File) => {
    if (file.size > 10 * 1024 * 1024) return toast('error', 'Arquivo deve ter até 10 MB');
    setUp(kind);
    try {
      const u = await api<{ token: string; path: string }>(`proposal/${token}`, { body: { action: 'vehicle_doc_upload_url', verify, vehicle_id: v.id, kind, mime: file.type, size: file.size } });
      const { supabase } = await import('@/lib/supabase');
      const r = await supabase.storage.from('ops-files').uploadToSignedUrl(u.path, u.token, file, { contentType: file.type });
      if (r.error) throw new Error('Falha no envio do arquivo. Tente novamente.');
      await api(`proposal/${token}`, { body: { action: 'vehicle_doc_confirm', verify, vehicle_id: v.id, kind, path: u.path } });
      toast('success', 'Documento enviado!'); onSaved();
    } catch (e: any) { toast('error', e.message); } finally { setUp(null); }
  };
  return (
    <div className="border-t border-white/5 p-4">
      <fieldset disabled={locked} className="grid gap-3 sm:grid-cols-3">
        <Field label="Marca"><Input value={f.brand_name} onChange={set('brand_name')} /></Field>
        <Field label="Modelo"><Input value={f.model_name} onChange={set('model_name')} /></Field>
        <Field label="Ano"><Input inputMode="numeric" maxLength={4} value={f.year} onChange={(e) => setF({ ...f, year: onlyDigits(e.target.value) })} /></Field>
        <Field label="Cor"><Input value={f.color} onChange={set('color')} /></Field>
        {!f.noPlate ? <Field label="Placa"><Input value={f.plate} maxLength={8} onChange={set('plate')} /></Field>
          : <Field label="Motivo da ausência de placa"><Input value={f.plate_missing_reason} placeholder="Ex.: veículo 0 km" onChange={set('plate_missing_reason')} /></Field>}
        <Field label={f.noPlate ? 'Chassi (obrigatório)' : 'Chassi (opcional)'}><Input value={f.chassis} maxLength={17} onChange={set('chassis')} /></Field>
        <Field label="Motorização (opcional)"><Input value={f.engine} placeholder="Ex.: 1.6" onChange={set('engine')} /></Field>
        <Field label="Apelido (opcional)"><Input value={f.nickname} placeholder="Ex.: Caminhão 03" onChange={set('nickname')} /></Field>
        <Field label="RENAVAM (opcional)"><Input inputMode="numeric" value={f.renavam} onChange={(e) => setF({ ...f, renavam: onlyDigits(e.target.value) })} /></Field>
      </fieldset>
      {!locked && <Checkbox className="mt-3" checked={f.noPlate} onChange={(x) => setF({ ...f, noPlate: x })}>Veículo ainda sem placa</Checkbox>}
      <div className="mt-4 flex flex-wrap gap-2">
        {DOCS.map(([k, l]) => (
          <label key={k} className={cx('focus-within:ring-2 focus-within:ring-gold-500 inline-flex cursor-pointer items-center gap-2 rounded-xl border px-3 py-2 text-xs font-medium', v.doc_paths?.[k] ? 'border-emerald-500/40 text-emerald-300' : 'border-white/10 text-ink-200 hover:border-white/25')}>
            {up === k ? <Clock className="size-4 animate-spin" /> : v.doc_paths?.[k] ? <CheckCircle2 className="size-4" /> : <Upload className="size-4" />} {l}
            <input type="file" accept="application/pdf,image/jpeg,image/png,image/webp" className="sr-only" disabled={!!up} onChange={(e) => { const x = e.target.files?.[0]; if (x) upload(k, x); e.target.value = ''; }} />
          </label>
        ))}
      </div>
      {!locked && <Button className="mt-4 w-full sm:w-auto" loading={busy} onClick={save}>Salvar veículo</Button>}
    </div>
  );
}

export function InstallationStatus({ p }: { p: Proposal }) {
  const inst = p.sensitive?.installation;
  const active = p.quote.stage === 'active';
  return (
    <Card className="p-6">
      <motion.div initial={{ scale: 0.8, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} className="flex items-start gap-4">
        <span className={cx('flex size-12 shrink-0 items-center justify-center rounded-2xl', active ? 'bg-emerald-500 text-black' : 'bg-gold-500 text-black')}>{active ? <CheckCircle2 className="size-6" /> : <CalendarClock className="size-6" />}</span>
        <div>
          <p className="text-lg font-semibold">{active ? 'Rastreamento ativo!' : inst?.status === 'scheduled' ? 'Instalação agendada' : 'Pagamento confirmado'}</p>
          {active ? <p className="mt-1 text-ink-300">Bem-vindo à Rastrek. Onde você for, a Rastrek vai com você.</p>
            : inst?.status === 'scheduled' ? (
              <div className="mt-2 space-y-1 text-sm text-ink-200">
                <p className="flex items-center gap-2"><Clock className="size-4 text-gold-400" /> {inst.scheduled_date ? new Date(inst.scheduled_date + 'T12:00:00').toLocaleDateString('pt-BR', { weekday: 'long', day: '2-digit', month: 'long' }) : ''} {inst.scheduled_time ?? ''}</p>
                {inst.address && <p className="flex items-center gap-2"><MapPin className="size-4 text-gold-400" /> {inst.address}</p>}
              </div>
            ) : <p className="mt-1 text-ink-300">Nossa equipe entrará em contato para agendar a instalação.</p>}
        </div>
      </motion.div>
    </Card>
  );
}
