import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useSearchParams, Link } from 'react-router-dom';
import { AnimatePresence, motion } from 'framer-motion';
import { User, Building2, Truck, ArrowLeft, ArrowRight, Plus, Minus, Trash2, Search, Check, Wifi, Ban, Pencil } from 'lucide-react';
import { useConfig } from '@/lib/config';
import { api } from '@/lib/api';
import { getAttribution } from '@/lib/tracking';
import { Logo } from '@/components/brand';
import { Button, Field, Input, Checkbox, Notice, Spinner, cx, useToast, Modal } from '@/components/ui';
import { VehicleImage, normalizeKind } from '@/components/vehicle/VehicleArt';
import { maskPhone, normalizePhone, onlyDigits, isCPF, isCNPJ, maskDoc, isEmail } from '@/shared/validators';
import type { PublicConfig } from '@/lib/types';

type CustomerType = 'pf' | 'pj' | 'frota';
type PartnerLink = 'none' | 'xgs';
interface Item { uid: string; category_id: string; brand_id?: string; brand_name?: string; model_id?: string; model_name?: string; year?: number; quantity: number }
const STEPS = ['Perfil', 'Seus dados', 'Parcerias', 'Veículos', 'Confirmar'];
const uid = () => Math.random().toString(36).slice(2, 10);
const YEARS = Array.from({ length: new Date().getFullYear() + 2 - 1980 }, (_, i) => new Date().getFullYear() + 1 - i);

function OptionCard({ active, onClick, icon, title, text }: { active: boolean; onClick: () => void; icon: React.ReactNode; title: string; text?: string }) {
  return (
    <motion.button type="button" whileTap={{ scale: 0.97 }} onClick={onClick}
      className={cx('focus-ring relative flex w-full items-center gap-4 rounded-2xl border p-4 text-left transition sm:p-5', active ? 'border-gold-500 bg-gold-500/10' : 'border-white/10 bg-ink-900 hover:border-white/25')}>
      <span className={cx('flex size-12 shrink-0 items-center justify-center rounded-xl transition', active ? 'bg-gold-500 text-black' : 'bg-white/5 text-ink-200')}>{icon}</span>
      <span className="flex-1"><span className="block font-semibold">{title}</span>{text && <span className="mt-0.5 block text-sm text-ink-300">{text}</span>}</span>
      <span className={cx('flex size-6 items-center justify-center rounded-full border transition', active ? 'border-gold-500 bg-gold-500 text-black' : 'border-white/20')}>{active && <Check className="size-4" />}</span>
    </motion.button>
  );
}

function VehiclePicker({ cfg, initial, onSave, onClose }: { cfg: PublicConfig; initial: Item | null; onSave: (i: Item) => void; onClose: () => void }) {
  const [it, setIt] = useState<Item>(initial ?? { uid: uid(), category_id: '', quantity: 1 });
  const [q, setQ] = useState('');
  const [mq, setMq] = useState('');
  const cat = cfg.categories.find((c) => c.id === it.category_id);
  const brandsInCat = useMemo(() => {
    const ids = new Set(cfg.models.filter((m) => m.category_id === it.category_id).map((m) => m.brand_id));
    return cfg.brands.filter((b) => ids.has(b.id) && b.name.toLowerCase().includes(q.toLowerCase()));
  }, [cfg, it.category_id, q]);
  const models = useMemo(() => cfg.models.filter((m) => m.category_id === it.category_id && m.brand_id === it.brand_id && m.name.toLowerCase().includes(mq.toLowerCase())), [cfg, it, mq]);
  const hasCatalog = cfg.models.some((m) => m.category_id === it.category_id);
  const valid = !!it.category_id && it.quantity >= 1;
  const name = [it.brand_name, it.model_name].filter(Boolean).join(' ') || cat?.name || 'Veículo';
  const modelImg = it.model_id ? cfg.models.find((m) => m.id === it.model_id)?.image_url : null;

  return (
    <Modal open onClose={onClose} title={initial ? 'Editar veículo' : 'Adicionar veículo'} wide
      footer={<><Button variant="ghost" onClick={onClose}>Cancelar</Button><Button disabled={!valid} onClick={() => onSave(it)} icon={<Check className="size-4" />}>Salvar veículo</Button></>}>
      <div className="grid gap-6 md:grid-cols-[1fr_280px]">
        <div className="space-y-6">
          <div>
            <p className="mb-2 text-sm font-medium text-ink-200">Tipo de veículo</p>
            <div className="flex flex-wrap gap-2">
              {cfg.categories.map((c) => (
                <button key={c.id} type="button" onClick={() => setIt({ uid: it.uid, category_id: c.id, quantity: it.quantity })}
                  className={cx('focus-ring rounded-full border px-4 py-2 text-sm transition', it.category_id === c.id ? 'border-gold-500 bg-gold-500 text-black font-semibold' : 'border-white/10 hover:border-white/30')}>
                  {c.name}
                </button>
              ))}
            </div>
            {cat?.pricing_mode === 'custom' && <p className="mt-2 text-xs text-gold-300">Esta categoria recebe orçamento personalizado da nossa equipe.</p>}
          </div>
          {cat && (
            <div>
              <p className="mb-2 text-sm font-medium text-ink-200">Marca</p>
              {hasCatalog && (
                <div className="relative mb-2">
                  <Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-ink-400" />
                  <Input placeholder="Buscar marca" value={q} onChange={(e) => setQ(e.target.value)} className="h-11 pl-9" />
                </div>
              )}
              <div className="flex max-h-36 flex-wrap gap-2 overflow-y-auto">
                {brandsInCat.map((b) => (
                  <button key={b.id} type="button" onClick={() => setIt({ ...it, brand_id: b.id, brand_name: b.name, model_id: undefined, model_name: undefined })}
                    className={cx('focus-ring rounded-lg border px-3 py-1.5 text-sm transition', it.brand_id === b.id ? 'border-gold-500 bg-gold-500/15 text-gold-200' : 'border-white/10 hover:border-white/30')}>{b.name}</button>
                ))}
              </div>
              {!it.brand_id && <Input className="mt-2 h-11" placeholder="Outra marca (digite)" value={it.brand_id ? '' : it.brand_name ?? ''} onChange={(e) => setIt({ ...it, brand_id: undefined, brand_name: e.target.value, model_id: undefined })} />}
            </div>
          )}
          {cat && (it.brand_id || it.brand_name) && (
            <div>
              <p className="mb-2 text-sm font-medium text-ink-200">Modelo</p>
              {it.brand_id && models.length + (mq ? 1 : 0) > 0 && (
                <>
                  <div className="relative mb-2">
                    <Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-ink-400" />
                    <Input placeholder="Buscar modelo" value={mq} onChange={(e) => setMq(e.target.value)} className="h-11 pl-9" />
                  </div>
                  <div className="flex max-h-36 flex-wrap gap-2 overflow-y-auto">
                    {models.map((m) => (
                      <button key={m.id} type="button" onClick={() => setIt({ ...it, model_id: m.id, model_name: m.name })}
                        className={cx('focus-ring rounded-lg border px-3 py-1.5 text-sm transition', it.model_id === m.id ? 'border-gold-500 bg-gold-500/15 text-gold-200' : 'border-white/10 hover:border-white/30')}>{m.name}</button>
                    ))}
                  </div>
                </>
              )}
              {!it.model_id && <Input className="mt-2 h-11" placeholder="Outro modelo (digite)" value={it.model_name ?? ''} onChange={(e) => setIt({ ...it, model_id: undefined, model_name: e.target.value })} />}
              {it.model_id && <button type="button" onClick={() => setIt({ ...it, model_id: undefined, model_name: undefined })} className="mt-2 text-xs text-ink-400 hover:text-white">Não encontrei meu modelo</button>}
            </div>
          )}
          {cat && (
            <div className="grid grid-cols-2 gap-4">
              <Field label="Ano (opcional)">
                <select value={it.year ?? ''} onChange={(e) => setIt({ ...it, year: e.target.value ? Number(e.target.value) : undefined })} className="focus-ring h-12 w-full rounded-xl border border-white/10 bg-ink-850 px-3 text-white">
                  <option value="">—</option>{YEARS.map((y) => <option key={y} value={y}>{y}</option>)}
                </select>
              </Field>
              <Field label="Quantidade">
                <div className="flex h-12 items-center rounded-xl border border-white/10 bg-ink-850">
                  <button type="button" aria-label="Diminuir" onClick={() => setIt({ ...it, quantity: Math.max(1, it.quantity - 1) })} className="focus-ring flex h-full w-12 items-center justify-center text-ink-200 hover:text-white"><Minus className="size-4" /></button>
                  <input inputMode="numeric" value={it.quantity} onChange={(e) => setIt({ ...it, quantity: Math.min(5000, Math.max(1, Number(onlyDigits(e.target.value)) || 1)) })} className="w-full bg-transparent text-center font-semibold outline-none" aria-label="Quantidade" />
                  <button type="button" aria-label="Aumentar" onClick={() => setIt({ ...it, quantity: Math.min(5000, it.quantity + 1) })} className="focus-ring flex h-full w-12 items-center justify-center text-ink-200 hover:text-white"><Plus className="size-4" /></button>
                </div>
              </Field>
            </div>
          )}
        </div>
        <div className="flex flex-col items-center justify-center rounded-2xl bg-[radial-gradient(ellipse_at_bottom,rgba(253,184,19,0.12),transparent_70%)] p-4">
          <AnimatePresence mode="wait">
            <motion.div key={(it.model_id ?? '') + it.category_id} initial={{ x: -60, opacity: 0 }} animate={{ x: 0, opacity: 1 }} exit={{ x: 60, opacity: 0 }} transition={{ type: 'spring', stiffness: 120, damping: 18 }} className="w-full">
              <VehicleImage src={modelImg || cat?.generic_image_url || (!cat ? '/brand/vehicles/carro.webp' : null)} illustrative={!modelImg} kind={normalizeKind(cat?.kind)} alt={name} className="h-32 w-full" />
            </motion.div>
          </AnimatePresence>
          <p className="mt-3 text-center text-sm font-semibold">{name}{it.year ? ` ${it.year}` : ''}</p>
          {it.quantity > 1 && <p className="text-xs text-gold-300">{it.quantity} unidades</p>}
        </div>
      </div>
    </Modal>
  );
}

export default function Simulator() {
  const { config: cfg, error } = useConfig();
  const nav = useNavigate();
  const toast = useToast();
  const [params] = useSearchParams();
  const startedAt = useRef(Date.now());
  const [step, setStep] = useState(0);
  const [dir, setDir] = useState(1);
  const [type, setType] = useState<CustomerType>((params.get('tipo') as CustomerType) || 'pf');
  const [d, setD] = useState({ contact_name: '', company_name: '', trade_name: '', responsible_name: '', document: '', whatsapp: '', email: '', city: '' });
  const [partner, setPartner] = useState<PartnerLink>('none');
  const [offerId, setOfferId] = useState('');
  const [items, setItems] = useState<Item[]>([]);
  const [editing, setEditing] = useState<Item | null | 'new'>(null);
  const [term, setTerm] = useState<number>(24);
  const [consent, setConsent] = useState(false);
  const [hp, setHp] = useState('');
  const [busy, setBusy] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});

  const termOptions = useMemo(() => (!cfg ? [] : partner === 'none' ? (cfg.rules.conventional_terms ?? cfg.rules.allowed_terms) : cfg.rules.allowed_terms), [cfg, partner]);
  useEffect(() => { if (termOptions.length && !termOptions.includes(term)) setTerm(termOptions[termOptions.length - 1]); }, [termOptions]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!cfg) return;
    const conv = cfg.rules.conventional_terms ?? cfg.rules.allowed_terms;
    setTerm(conv.includes(cfg.rules.default_term) ? cfg.rules.default_term : conv[conv.length - 1]);
    if (!d.city && cfg.company.city) setD((x) => ({ ...x, city: cfg.company.city! }));
    const slug = params.get('categoria');
    const c = slug && cfg.categories.find((x) => x.slug === slug);
    if (c && !items.length) setItems([{ uid: uid(), category_id: c.id, quantity: 1 }]);
  }, [cfg]); // eslint-disable-line react-hooks/exhaustive-deps

  if (error) return <div className="flex min-h-screen items-center justify-center p-6"><Notice tone="error" title="Não foi possível carregar o simulador">{error}</Notice></div>;
  if (!cfg) return <div className="flex min-h-screen items-center justify-center"><Spinner className="size-7" /></div>;

  const xgs = cfg.partners.find((p) => p.slug === 'xgs');
  const totalQty = items.reduce((s, i) => s + i.quantity, 0);

  const validate = (s: number) => {
    const e: Record<string, string> = {};
    if (s === 1) {
      if (d.contact_name.trim().length < 3) e.contact_name = 'Informe seu nome';
      if (type !== 'pf' && d.company_name.trim().length < 2) e.company_name = 'Informe a empresa';
      if (!normalizePhone(d.whatsapp)) e.whatsapp = 'WhatsApp inválido (com DDD)';
      if (d.city.trim().length < 2) e.city = 'Informe a cidade';
      const doc = onlyDigits(d.document);
      if (doc && !(doc.length === 11 ? isCPF(doc) : isCNPJ(doc))) e.document = 'CPF/CNPJ inválido';
      if (d.email && !isEmail(d.email)) e.email = 'E-mail inválido';
    }
    if (s === 2 && partner === 'xgs' && xgs?.offers.length && !offerId) e.offer = 'Selecione seu plano de internet XGS';
    if (s === 3 && !items.length) e.items = 'Adicione pelo menos um veículo';
    if (s === 4 && !consent) e.consent = 'Autorize o uso dos dados para gerar a proposta';
    setErrors(e);
    return !Object.keys(e).length;
  };
  // Sem parceria divulgada, a etapa "Parcerias" é pulada.
  const skip = (n: number) => (n === 2 && !xgs);
  const go = (n: number) => { if (n > step && !validate(step)) return; const t = skip(n) ? n + (n > step ? 1 : -1) : n; setDir(t > step ? 1 : -1); setStep(t); window.scrollTo({ top: 0, behavior: 'smooth' }); };
  const shown = STEPS.filter((_, i) => !skip(i));
  const shownIdx = shown.indexOf(STEPS[step]);

  const submit = async () => {
    if (!validate(4)) return;
    setBusy(true);
    try {
      const r = await api<{ token: string; code: string }>('quotes', { body: {
        customer_type: type, ...d, document: onlyDigits(d.document) || undefined, whatsapp: onlyDigits(d.whatsapp),
        partner_link: partner, partner_offer_id: offerId || undefined, term, consent,
        items: items.map(({ uid: _u, ...i }) => i), ...getAttribution(), website: hp, elapsed_ms: Date.now() - startedAt.current,
      } });
      try {
        const saved = JSON.parse(localStorage.getItem('rk_props') || '[]');
        localStorage.setItem('rk_props', JSON.stringify([{ token: r.token, code: r.code, at: Date.now() }, ...saved].slice(0, 10)));
        sessionStorage.setItem(`rk_v_${r.token}`, onlyDigits(d.whatsapp).slice(-4));
      } catch { /* armazenamento indisponível */ }
      nav(`/p/${r.token}?novo=1`);
    } catch (e: any) { toast('error', e.message); setBusy(false); }
  };

  const set = (k: keyof typeof d) => (e: React.ChangeEvent<HTMLInputElement>) => setD({ ...d, [k]: e.target.value });

  return (
    <div className="min-h-screen bg-ink-950 pb-32">
      <header className="glass sticky top-0 z-30 border-b border-white/5">
        <div className="mx-auto flex h-16 max-w-3xl items-center justify-between px-4">
          <Link to="/" className="focus-ring rounded-lg"><Logo /></Link>
          <span className="text-sm text-ink-300">Etapa {shownIdx + 1} de {shown.length}</span>
        </div>
        <div className="h-1 bg-white/5"><motion.div className="h-full bg-gold-500" animate={{ width: `${((shownIdx + 1) / shown.length) * 100}%` }} transition={{ type: 'spring', stiffness: 120, damping: 20 }} /></div>
      </header>

      <main className="mx-auto max-w-3xl px-4 pt-8">
        <input tabIndex={-1} autoComplete="off" value={hp} onChange={(e) => setHp(e.target.value)} name="website" className="absolute -left-[9999px] h-0 w-0 opacity-0" aria-hidden />
        <AnimatePresence mode="wait" custom={dir}>
          <motion.section key={step} custom={dir} initial={{ opacity: 0, x: dir * 40 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: dir * -40 }} transition={{ duration: 0.28, ease: [0.22, 1, 0.36, 1] }}>
            <p className="text-sm font-semibold uppercase tracking-[0.2em] text-gold-500">{STEPS[step]}</p>

            {step === 0 && (
              <>
                <h1 className="mt-2 text-3xl font-bold tracking-tight">Para quem é o rastreamento?</h1>
                <div className="mt-8 space-y-3">
                  <OptionCard active={type === 'pf'} onClick={() => setType('pf')} icon={<User className="size-6" />} title="Pessoa física" text="Para o seu veículo ou da família" />
                  <OptionCard active={type === 'pj'} onClick={() => setType('pj')} icon={<Building2 className="size-6" />} title="Empresa" text="Veículos em nome de CNPJ" />
                  <OptionCard active={type === 'frota'} onClick={() => setType('frota')} icon={<Truck className="size-6" />} title="Frota" text="Transportadoras e frotas com vários veículos" />
                </div>
              </>
            )}

            {step === 1 && (
              <>
                <h1 className="mt-2 text-3xl font-bold tracking-tight">Seus dados de contato</h1>
                <p className="mt-2 text-ink-300">Usamos para enviar sua proposta. Não é preciso criar conta.</p>
                <div className="mt-8 grid gap-4 sm:grid-cols-2">
                  {type !== 'pf' && <Field label="Razão social / empresa" error={errors.company_name} className="sm:col-span-2"><Input value={d.company_name} onChange={set('company_name')} autoComplete="organization" /></Field>}
                  {type !== 'pf' && <Field label="Nome fantasia (opcional)"><Input value={d.trade_name} onChange={set('trade_name')} /></Field>}
                  <Field label={type === 'pf' ? 'Nome completo' : 'Seu nome (contato)'} error={errors.contact_name}><Input value={d.contact_name} onChange={set('contact_name')} autoComplete="name" /></Field>
                  {type !== 'pf' && <Field label="Responsável pela empresa (opcional)"><Input value={d.responsible_name} onChange={set('responsible_name')} /></Field>}
                  <Field label="WhatsApp" error={errors.whatsapp}><Input inputMode="tel" autoComplete="tel" placeholder="(77) 90000-0000" value={maskPhone(d.whatsapp)} onChange={(e) => setD({ ...d, whatsapp: onlyDigits(e.target.value) })} /></Field>
                  <Field label="Cidade" error={errors.city}><Input value={d.city} onChange={set('city')} autoComplete="address-level2" /></Field>
                  <Field label="E-mail (opcional)" error={errors.email}><Input type="email" value={d.email} onChange={set('email')} autoComplete="email" /></Field>
                  <Field label={`${type === 'pf' ? 'CPF' : 'CNPJ'} (opcional nesta etapa)`} error={errors.document} hint="Necessário apenas na contratação."><Input inputMode="numeric" value={maskDoc(d.document)} onChange={(e) => setD({ ...d, document: onlyDigits(e.target.value) })} /></Field>
                </div>
              </>
            )}

            {step === 2 && (
              <>
                <h1 className="mt-2 text-3xl font-bold tracking-tight">Você é cliente XGS Telecom?</h1>
                <p className="mt-2 text-ink-300">Clientes XGS têm mensalidades menores no rastreamento, após a confirmação do vínculo.</p>
                <div className="mt-8 space-y-3">
                  <OptionCard active={partner === 'none'} onClick={() => setPartner('none')} icon={<Ban className="size-6" />} title="Não sou cliente XGS" text="Rastrek individual" />
                  {xgs && <OptionCard active={partner === 'xgs'} onClick={() => setPartner('xgs')} icon={<Wifi className="size-6" />} title={`Sou cliente ${xgs.name}`} text="XGS + Rastrek" />}
                </div>
                {partner === 'xgs' && xgs && xgs.offers.length > 0 && (
                  <motion.div initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: 'auto' }} className="mt-6">
                    <p className="mb-3 text-sm font-medium text-ink-200">Qual a velocidade da sua internet XGS?</p>
                    <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                      {xgs.offers.map((o) => (
                        <button key={o.id} type="button" onClick={() => setOfferId(o.id)} className={cx('focus-ring rounded-xl border px-3 py-3 text-sm font-semibold transition', offerId === o.id ? 'border-gold-500 bg-gold-500 text-black' : 'border-white/10 hover:border-white/30')}>{o.name}</button>
                      ))}
                    </div>
                    {errors.offer && <p className="mt-2 text-xs text-red-400">{errors.offer}</p>}
                  </motion.div>
                )}
                {partner !== 'none' && <Notice className="mt-6" tone="info">O desconto de parceiro é confirmado manualmente pela nossa equipe em até {cfg.rules.partner_validation_hours}h após você escolher o plano.</Notice>}
              </>
            )}

            {step === 3 && (
              <>
                <h1 className="mt-2 text-3xl font-bold tracking-tight">{type === 'pf' ? 'Qual veículo vamos proteger?' : 'Quais veículos vamos proteger?'}</h1>
                <p className="mt-2 text-ink-300">Adicione um ou vários veículos — carros, motos, caminhões e mais.</p>
                <div className="mt-8 space-y-3">
                  <AnimatePresence initial={false}>
                    {items.map((it) => {
                      const c = cfg.categories.find((x) => x.id === it.category_id);
                      const name = [it.brand_name, it.model_name].filter(Boolean).join(' ') || c?.name;
                      return (
                        <motion.div key={it.uid} layout initial={{ opacity: 0, x: -30 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: 30, height: 0 }}
                          className="flex items-center gap-4 rounded-2xl border border-white/10 bg-ink-900 p-3">
                          <VehicleImage src={(it.model_id && cfg.models.find((m) => m.id === it.model_id)?.image_url) || c?.generic_image_url} kind={normalizeKind(c?.kind)} alt={name ?? ''} className="h-14 w-24 shrink-0" showTag={false} />
                          <div className="min-w-0 flex-1">
                            <p className="truncate font-semibold">{name}{it.year ? ` ${it.year}` : ''}</p>
                            <p className="text-sm text-ink-300">{c?.name} · {it.quantity} {it.quantity > 1 ? 'unidades' : 'unidade'}</p>
                          </div>
                          <button onClick={() => setEditing(it)} className="focus-ring rounded-lg p-2 text-ink-300 hover:bg-white/5 hover:text-white" aria-label="Editar"><Pencil className="size-4" /></button>
                          <button onClick={() => setItems(items.filter((x) => x.uid !== it.uid))} className="focus-ring rounded-lg p-2 text-ink-300 hover:bg-red-500/10 hover:text-red-400" aria-label="Remover"><Trash2 className="size-4" /></button>
                        </motion.div>
                      );
                    })}
                  </AnimatePresence>
                  <button type="button" onClick={() => setEditing('new')} className="focus-ring flex w-full items-center justify-center gap-2 rounded-2xl border border-dashed border-white/20 py-5 text-sm font-semibold text-ink-200 transition hover:border-gold-500 hover:text-gold-300">
                    <Plus className="size-5" /> Adicionar veículo
                  </button>
                  {errors.items && <p className="text-xs text-red-400">{errors.items}</p>}
                  {totalQty > 1 && <p className="text-right text-sm text-ink-300">Total: <b className="text-white">{totalQty} veículos</b></p>}
                </div>
              </>
            )}

            {step === 4 && (
              <>
                <h1 className="mt-2 text-3xl font-bold tracking-tight">Prazo do contrato</h1>
                <p className="mt-2 text-sm text-ink-300">{partner === 'none' ? 'Escolha o prazo do contrato: 12 ou 24 meses. Em 24 meses a mensalidade é menor.' : 'Clientes XGS: 12 ou 24 meses, mediante validação do vínculo.'} Instalação inclusa e 1ª mensalidade grátis.</p>
                <div className="mt-6 grid grid-cols-2 gap-3">
                  {termOptions.map((t) => (
                    <button key={t} type="button" onClick={() => setTerm(t)} className={cx('focus-ring rounded-2xl border p-5 text-left transition', term === t ? 'border-gold-500 bg-gold-500/10' : 'border-white/10 bg-ink-900 hover:border-white/25')}>
                      <span className="block text-3xl font-bold">{t}</span><span className="text-sm text-ink-300">meses</span>
                    </button>
                  ))}
                </div>
                <div className="mt-8 rounded-2xl border border-white/10 bg-ink-900 p-5 text-sm">
                  <p className="font-semibold">Resumo</p>
                  <dl className="mt-3 grid grid-cols-[auto_1fr] gap-x-6 gap-y-1.5 text-ink-300">
                    <dt>Cliente</dt><dd className="text-white">{type === 'pf' ? d.contact_name : d.company_name}</dd>
                    <dt>WhatsApp</dt><dd className="text-white">{maskPhone(d.whatsapp)}</dd>
                    {xgs && <><dt>Parceria</dt><dd className="text-white">{partner === 'xgs' ? 'XGS Telecom' : 'Nenhuma'}</dd></>}
                    <dt>Veículos</dt><dd className="text-white">{totalQty}</dd>
                  </dl>
                </div>
                <Checkbox className="mt-6" checked={consent} onChange={(v) => { setConsent(v); if (v) setErrors(({ consent: _c, ...rest }) => rest); }}>
                  {cfg.rules.consent_text} <Link to="/privacidade" target="_blank" className="text-gold-400 underline">Política de privacidade</Link>
                </Checkbox>
                {errors.consent && <p className="mt-2 text-xs text-red-400">{errors.consent}</p>}
              </>
            )}
          </motion.section>
        </AnimatePresence>
      </main>

      <div className="glass fixed inset-x-0 bottom-0 z-30 border-t border-white/5 pb-[env(safe-area-inset-bottom)]">
        <div className="mx-auto flex max-w-3xl items-center justify-between gap-3 px-4 py-3">
          <Button variant="ghost" onClick={() => (step === 0 ? nav('/') : go(step - 1))} icon={<ArrowLeft className="size-4" />}>Voltar</Button>
          {step < 4 ? <Button size="lg" onClick={() => go(step + 1)}>Continuar <ArrowRight className="size-4" /></Button>
            : <Button size="lg" loading={busy} onClick={submit}>Gerar minha proposta</Button>}
        </div>
      </div>

      {editing && <VehiclePicker cfg={cfg} initial={editing === 'new' ? null : editing} onClose={() => setEditing(null)}
        onSave={(i) => { setItems((s) => (s.some((x) => x.uid === i.uid) ? s.map((x) => (x.uid === i.uid ? i : x)) : [...s, i])); setEditing(null); }} />}
    </div>
  );
}
