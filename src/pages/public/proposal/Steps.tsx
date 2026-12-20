import { useEffect, useMemo, useState } from 'react';
import { motion } from 'framer-motion';
import QRCode from 'qrcode';
import { ShieldCheck, Copy, Upload, FileText, CheckCircle2, Clock, Download, MapPin, CalendarClock } from 'lucide-react';
import { api } from '@/lib/api';
import { Button, Field, Input, Card, Notice, Checkbox, useToast, cx } from '@/components/ui';
import { maskDoc, maskPhone, onlyDigits, isCPF, isCNPJ, isEmail, normalizePhone, isPlate } from '@/shared/validators';
import { buildPixPayload, normalizePixKey } from '@/shared/pix';
import { sha256Hex } from '@/shared/contract';
import { fmtBRL } from '@/shared/money';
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

export function ContractDataForm({ p, token, verify, onDone }: { p: Proposal; token: string; verify: string; onDone: () => void }) {
  const toast = useToast();
  const pj = p.quote.customer_type !== 'pf';
  const c = p.sensitive?.customer;
  const [f, setF] = useState({
    name: c?.name ?? (pj ? p.quote.company_name ?? '' : p.quote.contact_name), trade_name: c?.trade_name ?? p.quote.trade_name ?? '', document: c?.document ?? '',
    responsible_name: c?.responsible_name ?? p.quote.responsible_name ?? (pj ? p.quote.contact_name : ''), responsible_document: c?.responsible_document ?? '',
    email: c?.email ?? '', phone: c?.phone ?? '', address_zip: c?.address_zip ?? '', address_street: c?.address_street ?? '', address_number: c?.address_number ?? '',
    address_complement: c?.address_complement ?? '', address_district: c?.address_district ?? '', address_city: c?.address_city ?? p.quote.city ?? '', address_state: c?.address_state ?? 'BA',
  });
  const slots = useMemo(() => p.items.flatMap((it) => Array.from({ length: it.quantity }, (_, i) => ({ it, i }))), [p.items]);
  const prev = p.sensitive?.vehicles ?? [];
  const [vs, setVs] = useState(() => slots.map(({ it }, idx) => {
    const old = prev.filter((v: any) => v.quote_item_id === it.id)[slots.slice(0, idx).filter((s) => s.it.id === it.id).length];
    return { quote_item_id: it.id, brand_name: old?.brand_name ?? it.brand_name ?? '', model_name: old?.model_name ?? it.model_name ?? '', year: String(old?.year ?? it.year ?? ''), plate: old?.plate ?? '', color: old?.color ?? '', chassis: old?.chassis ?? '', renavam: old?.renavam ?? '' };
  }));
  const [err, setErr] = useState<Record<string, string>>({});
  const [dueDay, setDueDay] = useState<string>(String(p.sensitive?.due_day ?? ''));
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setF({ ...f, [k]: e.target.value });

  const lookupCep = async (cep: string) => {
    if (onlyDigits(cep).length !== 8) return;
    try {
      const r = await fetch(`https://viacep.com.br/ws/${onlyDigits(cep)}/json/`).then((x) => x.json());
      if (!r.erro) setF((s) => ({ ...s, address_street: r.logradouro || s.address_street, address_district: r.bairro || s.address_district, address_city: r.localidade || s.address_city, address_state: r.uf || s.address_state }));
    } catch { /* preenchimento manual */ }
  };

  const submit = async () => {
    const e: Record<string, string> = {};
    if (f.name.trim().length < 3) e.name = 'Obrigatório';
    if (pj ? !isCNPJ(f.document) : !isCPF(f.document)) e.document = pj ? 'CNPJ inválido' : 'CPF inválido';
    if (pj && f.responsible_name.trim().length < 3) e.responsible_name = 'Obrigatório';
    if (pj && !isCPF(f.responsible_document)) e.responsible_document = 'CPF inválido';
    if (!isEmail(f.email)) e.email = 'E-mail inválido';
    if (!normalizePhone(f.phone)) e.phone = 'Telefone inválido';
    if (onlyDigits(f.address_zip).length !== 8) e.address_zip = 'CEP inválido';
    for (const k of ['address_street', 'address_number', 'address_district', 'address_city'] as const) if (!f[k].trim()) e[k] = 'Obrigatório';
    if (!dueDay) e.due_day = 'Escolha o dia';
    vs.forEach((v, i) => { if (!isPlate(v.plate)) e[`p${i}`] = 'Placa inválida'; if (!/^\d{4}$/.test(v.year)) e[`y${i}`] = 'Ano'; if (!v.color.trim()) e[`c${i}`] = 'Cor'; });
    setErr(e);
    if (Object.keys(e).length) { toast('error', 'Revise os campos destacados.'); return; }
    setBusy(true);
    try {
      await api(`proposal/${token}`, { body: { action: 'submit_contract_data', verify, due_day: Number(dueDay), person: { ...f, document: onlyDigits(f.document), responsible_document: onlyDigits(f.responsible_document), phone: onlyDigits(f.phone), address_zip: onlyDigits(f.address_zip) }, vehicles: vs } });
      toast('success', 'Dados enviados com sucesso!');
      onDone();
    } catch (x: any) { toast('error', x.message); } finally { setBusy(false); }
  };

  return (
    <div className="space-y-6">
      <Card className="p-5 sm:p-6">
        <p className="mb-4 font-semibold">{pj ? 'Dados da empresa contratante' : 'Seus dados'}</p>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={pj ? 'Razão social' : 'Nome completo'} error={err.name}><Input value={f.name} onChange={set('name')} /></Field>
          <Field label={pj ? 'CNPJ' : 'CPF'} error={err.document}><Input inputMode="numeric" value={maskDoc(f.document)} onChange={(e) => setF({ ...f, document: onlyDigits(e.target.value) })} /></Field>
          {pj && <Field label="Nome fantasia"><Input value={f.trade_name} onChange={set('trade_name')} /></Field>}
          {pj && <Field label="Responsável legal" error={err.responsible_name}><Input value={f.responsible_name} onChange={set('responsible_name')} /></Field>}
          {pj && <Field label="CPF do responsável" error={err.responsible_document}><Input inputMode="numeric" value={maskDoc(f.responsible_document)} onChange={(e) => setF({ ...f, responsible_document: onlyDigits(e.target.value) })} /></Field>}
          <Field label="E-mail" error={err.email}><Input type="email" value={f.email} onChange={set('email')} /></Field>
          <Field label="Telefone" error={err.phone}><Input inputMode="tel" value={maskPhone(f.phone)} onChange={(e) => setF({ ...f, phone: onlyDigits(e.target.value) })} /></Field>
          <Field label="CEP" error={err.address_zip}><Input inputMode="numeric" value={f.address_zip.replace(/^(\d{5})(\d)/, '$1-$2')} onChange={(e) => { const v = onlyDigits(e.target.value).slice(0, 8); setF({ ...f, address_zip: v }); lookupCep(v); }} /></Field>
          <Field label="Endereço" error={err.address_street} className="sm:col-span-2"><Input value={f.address_street} onChange={set('address_street')} /></Field>
          <Field label="Número" error={err.address_number}><Input value={f.address_number} onChange={set('address_number')} /></Field>
          <Field label="Complemento"><Input value={f.address_complement} onChange={set('address_complement')} /></Field>
          <Field label="Bairro" error={err.address_district}><Input value={f.address_district} onChange={set('address_district')} /></Field>
          <div className="grid grid-cols-[1fr_90px] gap-3">
            <Field label="Cidade" error={err.address_city}><Input value={f.address_city} onChange={set('address_city')} /></Field>
            <Field label="UF"><select value={f.address_state} onChange={set('address_state')} className="focus-ring h-12 w-full rounded-xl border border-white/10 bg-ink-850 px-2 text-white">{UF.map((u) => <option key={u}>{u}</option>)}</select></Field>
          </div>
        </div>
      </Card>
      <Card className="p-5 sm:p-6">
        <p className="mb-4 font-semibold">Dados dos veículos ({vs.length})</p>
        <div className="space-y-4">
          {vs.map((v, i) => (
            <div key={i} className="rounded-xl border border-white/5 bg-ink-850/60 p-4">
              <p className="mb-3 text-sm text-ink-300">Veículo {i + 1} · {slots[i].it.category_name}</p>
              <div className="grid gap-3 sm:grid-cols-4">
                <Field label="Marca"><Input value={v.brand_name} onChange={(e) => setVs(vs.map((x, j) => (j === i ? { ...x, brand_name: e.target.value } : x)))} /></Field>
                <Field label="Modelo"><Input value={v.model_name} onChange={(e) => setVs(vs.map((x, j) => (j === i ? { ...x, model_name: e.target.value } : x)))} /></Field>
                <Field label="Placa" error={err[`p${i}`]}><Input value={v.plate} maxLength={8} onChange={(e) => setVs(vs.map((x, j) => (j === i ? { ...x, plate: e.target.value.toUpperCase() } : x)))} /></Field>
                <Field label="Ano" error={err[`y${i}`]}><Input inputMode="numeric" maxLength={4} value={v.year} onChange={(e) => setVs(vs.map((x, j) => (j === i ? { ...x, year: onlyDigits(e.target.value) } : x)))} /></Field>
                <Field label="Cor" error={err[`c${i}`]}><Input value={v.color} onChange={(e) => setVs(vs.map((x, j) => (j === i ? { ...x, color: e.target.value } : x)))} /></Field>
                <Field label="Chassi (opcional)"><Input value={v.chassis} onChange={(e) => setVs(vs.map((x, j) => (j === i ? { ...x, chassis: e.target.value.toUpperCase() } : x)))} /></Field>
                <Field label="RENAVAM (opcional)"><Input inputMode="numeric" value={v.renavam} onChange={(e) => setVs(vs.map((x, j) => (j === i ? { ...x, renavam: onlyDigits(e.target.value) } : x)))} /></Field>
              </div>
            </div>
          ))}
        </div>
      </Card>
      <Card className="p-5 sm:p-6">
        <Field label="Dia de vencimento das mensalidades" error={err.due_day} hint="A 1ª mensalidade é grátis; as cobranças seguintes vencem neste dia.">
          <select value={dueDay} onChange={(e) => setDueDay(e.target.value)} className="focus-ring h-12 w-full rounded-xl border border-white/10 bg-ink-850 px-3 text-white sm:w-48">
            <option value="">Selecione</option>{Array.from({ length: 28 }, (_, i) => <option key={i + 1} value={i + 1}>Dia {i + 1}</option>)}
          </select>
        </Field>
      </Card>
      <Button size="lg" className="w-full" loading={busy} onClick={submit}>Enviar dados para o contrato</Button>
    </div>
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
  const payload = useMemo(() => (pix && pay ? buildPixPayload({ key: normalizePixKey(pix.key, pix.key_type), name: pix.beneficiary || p.company.name, city: pix.city || p.company.city || 'BRASIL', amountCents: pay.amount_cents, txid: pay.txid ?? undefined }) : null), [pix, pay, p.company]);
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
          <p className="mt-1 text-sm text-ink-300">Beneficiário: <span className="text-white">{pix?.beneficiary}</span></p>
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
          {pix?.instructions && <p className="mt-3 text-sm text-ink-300">{pix.instructions}</p>}
        </div>
      </div>
      <div className="mt-6 rounded-2xl border border-dashed border-white/15 p-5 text-center">
        <p className="text-sm text-ink-200">Após pagar, envie o comprovante (PDF, JPG ou PNG, até 5 MB).</p>
        <label className={cx('focus-ring mt-3 inline-flex h-12 cursor-pointer items-center gap-2 rounded-xl bg-gold-500 px-6 font-semibold text-black transition hover:bg-gold-400', busy && 'pointer-events-none opacity-60')}>
          <Upload className="size-4" /> {busy ? 'Enviando…' : 'Enviar comprovante'}
          <input type="file" accept="application/pdf,image/jpeg,image/png" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) upload(f); e.target.value = ''; }} />
        </label>
        <p className="mt-3 text-xs text-ink-400">O pagamento é confirmado somente após a conferência da entrada do valor em nossa conta.</p>
      </div>
    </Card>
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
