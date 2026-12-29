import { lazy, Suspense, useEffect, useState } from 'react';
import { Routes, Route, NavLink, Navigate, useNavigate, useLocation } from 'react-router-dom';
import { AnimatePresence, motion } from 'framer-motion';
import { CreditCard, LifeBuoy, Boxes, Mail, LayoutDashboard, Kanban, FileText, Users, Car, BadgeCheck, FileSignature, Wallet, Wrench, BookImage, Calculator, Gift, Percent, Handshake, Megaphone, BarChart3, UserCog, Settings, Building, Bell, LogOut, Menu, X, Plus } from 'lucide-react';
import { supabase, supabaseConfigured } from '@/lib/supabase';
import { Logo } from '@/components/brand';
import { Button, Field, Input, Notice, Spinner, Select, useToast, cx } from '@/components/ui';
import { AdminProvider, useAdmin, ROLE_LABEL, type Role } from './ctx';

const P = (f: () => Promise<any>) => lazy(f);
const Dashboard = P(() => import('./pages/Dashboard'));
const Crm = P(() => import('./pages/Crm'));
const Quotes = P(() => import('./pages/Quotes'));
const QuoteDetail = P(() => import('./pages/QuoteDetail'));
const NewQuote = P(() => import('./pages/NewQuote'));
const Customers = P(() => import('./pages/Customers'));
const NewClient = P(() => import('./pages/NewClient'));
const Vehicles = P(() => import('./pages/Vehicles'));
const Validations = P(() => import('./pages/Validations'));
const Contracts = P(() => import('./pages/Contracts'));
const PaymentMethods = P(() => import('./pages/PaymentMethods'));
const Payments = P(() => import('./pages/Payments'));
const Installations = P(() => import('./pages/Installations'));
const Catalog = P(() => import('./pages/Catalog'));
const Pricing = P(() => import('./pages/Pricing'));
const Benefits = P(() => import('./pages/Benefits'));
const Discounts = P(() => import('./pages/Discounts'));
const Partners = P(() => import('./pages/Partners'));
const Marketing = P(() => import('./pages/Marketing'));
const Reports = P(() => import('./pages/Reports'));
const UsersPage = P(() => import('./pages/Users'));
const SettingsPage = P(() => import('./pages/Settings'));
const Platform = P(() => import('./pages/Platform'));
const Tickets = P(() => import('./pages/Operations').then((m) => ({ default: m.TicketsPage })));
const Stock = P(() => import('./pages/Operations').then((m) => ({ default: m.StockPage })));
const Emails = P(() => import('./pages/Operations').then((m) => ({ default: m.EmailsPage })));

/** Painel exclusivo do proprietário. */
export const ADMIN_EMAIL = (import.meta.env.VITE_ADMIN_EMAIL || 'rastrekoeste@gmail.com').toLowerCase();
/** Contas de funcionários (comercial, financeiro, instalador): só com VITE_STAFF_LOGIN=true. Hoje o painel é exclusivo do proprietário;
 *  o servidor continua conferindo o papel de cada conta (e, fora da demonstração, o e-mail do proprietário). */
const STAFF_LOGIN = import.meta.env.VITE_STAFF_LOGIN === 'true';
const isAdminEmail = (e?: string | null) => STAFF_LOGIN || (e ?? '').trim().toLowerCase() === ADMIN_EMAIL;

type NavItem = { to: string; label: string; icon: any; roles: Role[] };
const ALL: Role[] = ['owner', 'commercial', 'financial', 'installer'];
/** Menu em seis grupos; cada grupo abre seus itens (somente o grupo da página atual fica aberto). */
const NAV: { group: string; icon: any; items: NavItem[] }[] = [
  { group: 'Início', icon: LayoutDashboard, items: [{ to: '', label: 'Início', icon: LayoutDashboard, roles: ['owner', 'commercial', 'financial'] }] },
  { group: 'Clientes e veículos', icon: Users, items: [
    { to: 'novo-cliente', label: 'Novo cliente', icon: Plus, roles: ['owner', 'commercial'] },
    { to: 'clientes', label: 'Clientes', icon: Users, roles: ['owner', 'commercial', 'financial'] },
    { to: 'veiculos', label: 'Veículos', icon: Car, roles: ALL },
  ] },
  { group: 'Orçamentos e contratos', icon: FileText, items: [
    { to: 'orcamentos', label: 'Orçamentos', icon: FileText, roles: ['owner', 'commercial', 'financial'] },
    { to: 'crm', label: 'Funil de vendas', icon: Kanban, roles: ['owner', 'commercial'] },
    { to: 'contratos', label: 'Contratos', icon: FileSignature, roles: ['owner', 'commercial', 'financial'] },
    { to: 'validacoes', label: 'Validações de parceiro', icon: BadgeCheck, roles: ['owner', 'commercial'] },
  ] },
  { group: 'Financeiro', icon: Wallet, items: [
    { to: 'pagamentos', label: 'Pagamentos', icon: Wallet, roles: ['owner', 'financial'] },
    { to: 'formas-pagamento', label: 'Formas de pagamento', icon: CreditCard, roles: ['owner', 'financial'] },
    { to: 'relatorios', label: 'Relatórios', icon: BarChart3, roles: ['owner', 'financial'] },
    { to: 'precos', label: 'Preços e custos', icon: Calculator, roles: ['owner', 'financial'] },
    { to: 'promocoes', label: 'Promoções e descontos', icon: Percent, roles: ['owner'] },
  ] },
  { group: 'Operacional', icon: Wrench, items: [
    { to: 'instalacoes', label: 'Instalações', icon: Wrench, roles: ALL },
    { to: 'estoque', label: 'Estoque', icon: Boxes, roles: ALL },
    { to: 'tickets', label: 'Atendimentos', icon: LifeBuoy, roles: ALL },
    { to: 'emails', label: 'E-mails', icon: Mail, roles: ['owner', 'commercial'] },
  ] },
  { group: 'Configurações', icon: Settings, items: [
    { to: 'configuracoes', label: 'Empresa e regras', icon: Settings, roles: ['owner'] },
    { to: 'catalogo', label: 'Catálogo de veículos', icon: BookImage, roles: ['owner', 'commercial'] },
    { to: 'beneficios', label: 'Benefícios e FAQ', icon: Gift, roles: ['owner', 'commercial'] },
    { to: 'divulgacao', label: 'Divulgação', icon: Megaphone, roles: ['owner', 'commercial'] },
    { to: 'parceiros', label: 'Parceiros', icon: Handshake, roles: ['owner'] },
    { to: 'usuarios', label: 'Usuários', icon: UserCog, roles: ['owner'] },
  ] },
];

function Login() {
  const toast = useToast();
  const [email, setEmail] = useState('');
  const [pw, setPw] = useState('');
  const [busy, setBusy] = useState(false);
  const [mode, setMode] = useState<'login' | 'reset'>('login');
  const submit = async (e: React.FormEvent) => {
    e.preventDefault(); setBusy(true);
    if (!isAdminEmail(email)) { toast('error', 'Acesso restrito ao e-mail do proprietário.'); setBusy(false); return; }
    if (mode === 'login') {
      const { data, error } = await supabase.auth.signInWithPassword({ email: email.trim(), password: pw });
      if (error) toast('error', /rate limit|too many/i.test(error.message) ? 'Muitas tentativas. Aguarde alguns minutos e tente novamente.' : /confirm/i.test(error.message) ? 'E-mail ainda não confirmado. Use o link recebido por e-mail.' : 'E-mail ou senha inválidos.');
      else if (!isAdminEmail(data.user?.email)) { await supabase.auth.signOut(); toast('error', 'Acesso restrito ao e-mail do proprietário.'); }
    } else {
      const { error } = await supabase.auth.resetPasswordForEmail(email, { redirectTo: `${location.origin}/admin/definir-senha` });
      toast(error ? 'error' : 'success', error ? (/rate limit|too many/i.test(error.message) ? 'Limite de envio de e-mails atingido. Aguarde cerca de 1 hora e tente novamente.' : 'Não foi possível enviar o link agora. Tente novamente mais tarde.') : 'Se o e-mail estiver cadastrado, você receberá o link de redefinição.');
    }
    setBusy(false);
  };
  return (
    <div className="flex min-h-screen items-center justify-center bg-ink-950 p-4">
      <motion.form onSubmit={submit} initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} className="w-full max-w-sm space-y-5 rounded-3xl border border-white/10 bg-ink-900 p-8">
        <Logo />
        <div><h1 className="text-xl font-bold">Área administrativa</h1><p className="text-xs text-ink-300">Acesso exclusivo do proprietário.</p><p className="text-sm text-ink-300">{mode === 'login' ? 'Entre com seu e-mail e senha.' : 'Informe seu e-mail para redefinir a senha.'}</p></div>
        {!supabaseConfigured && <Notice tone="error">Supabase não configurado (VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY).</Notice>}
        <Field label="E-mail"><Input type="email" autoComplete="username" required value={email} onChange={(e) => setEmail(e.target.value)} /></Field>
        {mode === 'login' && <Field label="Senha"><Input type="password" autoComplete="current-password" required value={pw} onChange={(e) => setPw(e.target.value)} /></Field>}
        <Button type="submit" className="w-full" loading={busy}>{mode === 'login' ? 'Entrar' : 'Enviar link'}</Button>
        <button type="button" onClick={() => setMode(mode === 'login' ? 'reset' : 'login')} className="w-full text-center text-sm text-ink-300 hover:text-white">{mode === 'login' ? 'Esqueci minha senha' : 'Voltar ao login'}</button>
      </motion.form>
    </div>
  );
}

function SetPassword() {
  const toast = useToast(); const nav = useNavigate();
  const [pw, setPw] = useState(''); const [pw2, setPw2] = useState(''); const [busy, setBusy] = useState(false);
  // O link do e-mail (convite ou "Esqueci minha senha") abre uma sessão temporária; sem ela, o link expirou.
  const [linkState, setLinkState] = useState<'checking' | 'ok' | 'invalid'>('checking');
  const [linkError, setLinkError] = useState('');
  useEffect(() => {
    const h = new URLSearchParams(location.hash.replace(/^#/, ''));
    const q = new URLSearchParams(location.search);
    const err = h.get('error_description') || q.get('error_description');
    if (err) { setLinkError(err.replace(/\+/g, ' ')); setLinkState('invalid'); return; }
    let done = false;
    const ok = () => { done = true; setLinkState('ok'); };
    const { data } = supabase.auth.onAuthStateChange((_e, s) => { if (s) ok(); });
    supabase.auth.getSession().then(({ data: d }) => { if (d.session) ok(); });
    const t = setTimeout(() => { if (!done) setLinkState('invalid'); }, 4000);
    return () => { clearTimeout(t); data.subscription.unsubscribe(); };
  }, []);
  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (pw.length < 10) return toast('error', 'Use pelo menos 10 caracteres.');
    if (pw !== pw2) return toast('error', 'As senhas não conferem.');
    setBusy(true); const { error } = await supabase.auth.updateUser({ password: pw }); setBusy(false);
    if (error) toast('error', error.message); else { toast('success', 'Senha definida!'); setPw(''); setPw2(''); nav('/admin'); }
  };
  return (
    <div className="flex min-h-screen items-center justify-center bg-ink-950 p-4">
      <form onSubmit={save} className="w-full max-w-sm space-y-5 rounded-3xl border border-white/10 bg-ink-900 p-8">
        <Logo /><h1 className="text-xl font-bold">Definir nova senha</h1>
        {linkState === 'checking' && <div className="flex justify-center py-4"><Spinner /></div>}
        {linkState === 'invalid' && <>
          <Notice tone="error" title="Link inválido ou expirado">{linkError || 'Abra o link mais recente recebido por e-mail ou solicite um novo em "Esqueci minha senha".'}</Notice>
          <Button type="button" className="w-full" onClick={() => nav('/admin')}>Ir para o login</Button>
        </>}
        {linkState === 'ok' && <>
          <Field label="Nova senha" hint="Mínimo de 10 caracteres."><Input type="password" autoComplete="new-password" required value={pw} onChange={(e) => setPw(e.target.value)} /></Field>
          <Field label="Confirme a nova senha"><Input type="password" autoComplete="new-password" required value={pw2} onChange={(e) => setPw2(e.target.value)} /></Field>
          <Button type="submit" className="w-full" loading={busy}>Salvar senha</Button>
        </>}
      </form>
    </div>
  );
}

function Notifications() {
  const { tenant } = useAdmin(); const nav = useNavigate();
  const [items, setItems] = useState<any[]>([]); const [open, setOpen] = useState(false);
  const [uid, setUid] = useState<string | null>(null);
  const load = async () => {
    if (!tenant) return;
    const r = await supabase.from('notifications').select('*').eq('tenant_id', tenant.id).order('created_at', { ascending: false }).limit(30);
    setItems(r.data ?? []);
  };
  useEffect(() => { supabase.auth.getUser().then((u) => setUid(u.data.user?.id ?? null)); load(); const t = setInterval(load, 60000); return () => clearInterval(t); }, [tenant?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const unread = items.filter((n) => !uid || !n.read_by?.includes(uid)).length;
  const markAll = async () => { await supabase.rpc('mark_notifications_read', { p_tenant: tenant!.id }); load(); };
  return (
    <div className="relative">
      <button onClick={() => setOpen(!open)} className="focus-ring relative rounded-xl p-2.5 text-ink-200 hover:bg-white/5" aria-label="Notificações">
        <Bell className="size-5" />{unread > 0 && <span className="absolute right-1 top-1 flex size-4 items-center justify-center rounded-full bg-gold-500 text-[10px] font-bold text-black">{unread > 9 ? '9+' : unread}</span>}
      </button>
      <AnimatePresence>
        {open && (
          <motion.div initial={{ opacity: 0, y: -6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} className="absolute right-0 top-12 z-40 w-[min(92vw,380px)] overflow-hidden rounded-2xl border border-white/10 bg-ink-850 shadow-2xl">
            <div className="flex items-center justify-between border-b border-white/5 px-4 py-3"><p className="font-semibold">Notificações</p>{unread > 0 && <button onClick={markAll} className="text-xs text-gold-400">Marcar como lidas</button>}</div>
            <div className="max-h-[60vh] overflow-y-auto">
              {items.length === 0 && <p className="p-6 text-center text-sm text-ink-400">Sem notificações.</p>}
              {items.map((n) => (
                <button key={n.id} onClick={() => { setOpen(false); if (n.link) nav(n.link); }} className={cx('block w-full border-b border-white/[0.03] px-4 py-3 text-left hover:bg-white/[0.03]', uid && !n.read_by?.includes(uid) && 'bg-gold-500/[0.04]')}>
                  <p className="text-sm font-medium">{n.title}</p><p className="text-xs text-ink-300">{n.body}</p><p className="mt-1 text-[11px] text-ink-500">{new Date(n.created_at).toLocaleString('pt-BR')}</p>
                </button>
              ))}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

function Shell() {
  const { tenant, tenants, setTenantId, isPlatform, session } = useAdmin();
  const [open, setOpen] = useState(false); const [openGroup, setOpenGroup] = useState<string | null>(null);
  const loc = useLocation(); const nav = useNavigate();
  useEffect(() => setOpen(false), [loc.pathname]);
  if (!tenant) return (
    <div className="flex min-h-screen items-center justify-center p-6">
      <div className="max-w-md space-y-4 text-center">
        <Notice tone="warn" title="Sem acesso a nenhuma empresa">Seu usuário ({session?.user.email}) não está vinculado a uma empresa. Peça ao proprietário um convite.</Notice>
        {isPlatform && <Button onClick={() => nav('/admin/plataforma')}>Gerenciar empresas</Button>}
        <Button variant="ghost" onClick={() => supabase.auth.signOut()}>Sair</Button>
      </div>
    </div>
  );
  const items = NAV.map((g) => ({ ...g, items: g.items.filter((i) => isPlatform || i.roles.includes(tenant.role)) })).filter((g) => g.items.length);
  const home = tenant.role === 'installer' ? 'instalacoes' : '';
  // Área fora do perfil (endereço digitado): bloqueia a tela; os dados também são protegidos pelo banco (RLS) e pelo servidor.
  const seg = loc.pathname.replace(/^\/admin\/?/, '').split('/')[0];
  const navItem = NAV.flatMap((g) => g.items).find((i) => i.to === seg && i.to !== '');
  const blocked = !isPlatform && ((navItem && !navItem.roles.includes(tenant.role)) || (seg === 'orcamentos' && tenant.role === 'installer'));
  const sidebar = (
    <nav className="flex h-full flex-col gap-6 overflow-y-auto p-4">
      <div className="flex items-center justify-between"><Logo /><button className="rounded-lg p-1.5 lg:hidden" onClick={() => setOpen(false)} aria-label="Fechar menu"><X className="size-5" /></button></div>
      {tenants.length > 1 && <Select value={tenant.id} onChange={(e) => setTenantId(e.target.value)} className="h-10 text-sm">{tenants.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</Select>}
      <div className="space-y-1">
        {items.map((g) => {
          const link = (i: NavItem, sub: boolean) => (
            <NavLink key={i.to} to={`/admin/${i.to}`} end={i.to === ''} onClick={() => setOpen(false)} className={({ isActive }) => cx('relative flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm transition-colors', sub && 'pl-10', isActive ? 'bg-gold-500/10 font-semibold text-gold-300' : 'text-ink-200 hover:bg-white/5 hover:text-white')}>
              {({ isActive }) => <>{isActive && <motion.span layoutId="nav-active" className="absolute left-0 top-1/2 h-5 w-1 -translate-y-1/2 rounded-full bg-gold-500" />}{!sub && <i.icon className="size-4" />}{sub ? i.label : g.group}</>}
            </NavLink>
          );
          if (g.group === 'Início') return link(g.items[0], false);
          const here = g.items.some((i) => loc.pathname.startsWith(`/admin/${i.to}`));
          const isOpen = openGroup === g.group || (openGroup === null && here);
          return (
            <div key={g.group}>
              <button type="button" onClick={() => setOpenGroup(isOpen ? '' : g.group)} aria-expanded={isOpen} className={cx('flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left text-sm transition-colors hover:bg-white/5', here ? 'text-white' : 'text-ink-200')}>
                <g.icon className="size-4" /><span className="flex-1">{g.group}</span><span className={cx('text-ink-500 transition-transform', isOpen && 'rotate-90')}>›</span>
              </button>
              {isOpen && <div className="mt-0.5 space-y-0.5">{g.items.map((i) => link(i, true))}</div>}
            </div>
          );
        })}
      </div>
      {isPlatform && <NavLink to="/admin/plataforma" className="flex items-center gap-3 rounded-xl px-3 py-2 text-sm text-ink-200 hover:bg-white/5"><Building className="size-4" />Plataforma (superadmin)</NavLink>}
      <div className="mt-auto rounded-xl border border-white/5 p-3 text-xs text-ink-400">
        <p className="truncate text-ink-200">{session?.user.email}</p><p>{ROLE_LABEL[tenant.role]}{isPlatform && ' · superadmin'}</p>
        <button onClick={() => supabase.auth.signOut()} className="mt-2 inline-flex items-center gap-1.5 text-ink-300 hover:text-white"><LogOut className="size-3.5" /> Sair</button>
      </div>
    </nav>
  );
  return (
    <div className="min-h-screen bg-ink-950 lg:pl-64">
      <aside className="fixed inset-y-0 left-0 z-40 hidden w-64 border-r border-white/5 bg-ink-900 lg:block">{sidebar}</aside>
      <AnimatePresence>
        {open && (
          <>
            <motion.div className="fixed inset-0 z-40 bg-black/60 lg:hidden" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={() => setOpen(false)} />
            <motion.aside className="fixed inset-y-0 left-0 z-50 w-72 border-r border-white/5 bg-ink-900 lg:hidden" initial={{ x: -300 }} animate={{ x: 0 }} exit={{ x: -300 }} transition={{ type: 'spring', stiffness: 400, damping: 40 }}>{sidebar}</motion.aside>
          </>
        )}
      </AnimatePresence>
      <header className="glass sticky top-0 z-30 flex h-16 items-center gap-3 border-b border-white/5 px-4 sm:px-6">
        <button className="rounded-lg p-2 lg:hidden" onClick={() => setOpen(true)} aria-label="Abrir menu"><Menu className="size-5" /></button>
        <p className="truncate font-semibold">{tenant.name}</p>
        <div className="ml-auto flex items-center gap-2">
          {tenant.role !== 'installer' && tenant.role !== 'financial' && <Button size="sm" onClick={() => nav('/admin/novo-cliente')} icon={<Plus className="size-4" />}><span className="hidden sm:inline">Novo cliente</span></Button>}
          <Notifications />
          <button onClick={() => supabase.auth.signOut()} className="focus-ring rounded-xl p-2.5 text-ink-200 hover:bg-white/5" aria-label="Sair" title="Sair"><LogOut className="size-5" /></button>
        </div>
      </header>
      <main className="mx-auto max-w-7xl p-4 sm:p-6">
        <Suspense fallback={<div className="flex justify-center p-20"><Spinner /></div>}>
          {blocked ? <Notice tone="warn" title="Área não disponível para o seu perfil">Seu acesso ({ROLE_LABEL[tenant.role]}) não inclui esta área. Use o menu ao lado.</Notice> : <Routes>
            <Route index element={home ? <Navigate to={`/admin/${home}`} replace /> : <Dashboard />} />
            <Route path="crm" element={<Crm />} />
            <Route path="orcamentos" element={<Quotes />} />
            <Route path="orcamentos/novo" element={<NewQuote />} />
            <Route path="orcamentos/:id" element={<QuoteDetail />} />
            <Route path="clientes" element={<Customers />} />
            <Route path="novo-cliente" element={<NewClient />} />
            <Route path="veiculos" element={<Vehicles />} />
            <Route path="validacoes" element={<Validations />} />
            <Route path="contratos" element={<Contracts />} />
            <Route path="pagamentos" element={<Payments />} />
            <Route path="formas-pagamento" element={<PaymentMethods />} />
            <Route path="instalacoes" element={<Installations />} />
            <Route path="estoque" element={<Stock />} />
            <Route path="tickets" element={<Tickets />} />
            <Route path="emails" element={<Emails />} />
            <Route path="catalogo" element={<Catalog />} />
            <Route path="precos" element={<Pricing />} />
            <Route path="beneficios" element={<Benefits />} />
            <Route path="promocoes" element={<Discounts />} />
            <Route path="parceiros" element={<Partners />} />
            <Route path="divulgacao" element={<Marketing />} />
            <Route path="relatorios" element={<Reports />} />
            <Route path="usuarios" element={<UsersPage />} />
            <Route path="configuracoes" element={<SettingsPage />} />
            <Route path="plataforma" element={isPlatform ? <Platform /> : <Navigate to="/admin" />} />
            <Route path="*" element={<Navigate to="/admin" />} />
          </Routes>}
        </Suspense>
      </main>
    </div>
  );
}

function Denied({ email }: { email?: string | null }) {
  return (
    <div className="flex min-h-screen items-center justify-center p-6">
      <div className="max-w-md space-y-4 text-center">
        <Notice tone="error" title="Acesso restrito">O painel é exclusivo do proprietário. A conta {email} não tem acesso.</Notice>
        <Button onClick={() => supabase.auth.signOut()} icon={<LogOut className="size-4" />}>Sair</Button>
      </div>
    </div>
  );
}

function ForcePasswordChange({ onDone }: { onDone: () => void }) {
  const toast = useToast(); const [pw, setPw] = useState(''); const [pw2, setPw2] = useState(''); const [busy, setBusy] = useState(false);
  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (pw.length < 10) return toast('error', 'Use pelo menos 10 caracteres.');
    if (/^(\d)\1+$|^12345/.test(pw)) return toast('error', 'Escolha uma senha menos previsível.');
    if (pw !== pw2) return toast('error', 'As senhas não conferem.');
    setBusy(true); const { error } = await supabase.auth.updateUser({ password: pw });
    if (error) { setBusy(false); return toast('error', error.message); }
    const r = await supabase.rpc('my_password_change_required'); setBusy(false);
    if (r.data === true) return toast('error', 'A senha não foi alterada. Tente novamente.');
    toast('success', 'Senha alterada! Bem-vindo ao painel.'); onDone();
  };
  return (
    <div className="flex min-h-screen items-center justify-center bg-ink-950 p-4">
      <form onSubmit={save} className="w-full max-w-sm space-y-5 rounded-3xl border border-white/10 bg-ink-900 p-8">
        <Logo /><h1 className="text-xl font-bold">Troque sua senha provisória</h1>
        <p className="text-sm text-ink-400">Por segurança, defina uma senha pessoal antes de acessar o painel. Use pelo menos 10 caracteres.</p>
        <Field label="Nova senha"><Input type="password" autoComplete="new-password" value={pw} onChange={(e) => setPw(e.target.value)} /></Field>
        <Field label="Confirme a nova senha"><Input type="password" autoComplete="new-password" value={pw2} onChange={(e) => setPw2(e.target.value)} /></Field>
        <Button type="submit" loading={busy} className="w-full">Salvar nova senha</Button>
        <button type="button" onClick={() => supabase.auth.signOut()} className="w-full text-center text-xs text-ink-400 hover:text-white">Sair</button>
      </form>
    </div>
  );
}

function PasswordGate({ children }: { children: React.ReactNode }) {
  const [state, setState] = useState<'checking' | 'required' | 'ok'>('checking');
  useEffect(() => { supabase.rpc('my_password_change_required').then((r) => setState(r.data === true ? 'required' : 'ok')); }, []);
  if (state === 'checking') return <div className="flex min-h-screen items-center justify-center"><Spinner className="size-7" /></div>;
  if (state === 'required') return <ForcePasswordChange onDone={() => location.reload()} />;
  return <>{children}</>;
}

function Gate() {
  const { ready, session } = useAdmin();
  const loc = useLocation();
  if (loc.pathname.startsWith('/admin/definir-senha')) return <SetPassword />;
  if (!ready) return <div className="flex min-h-screen items-center justify-center"><Spinner className="size-7" /></div>;
  if (!session) return <Login />;
  if (!isAdminEmail(session.user.email)) return <Denied email={session.user.email} />;
  return <PasswordGate><Shell /></PasswordGate>;
}

export default function AdminApp() {
  useEffect(() => { document.title = 'Admin — Rastrek Oeste'; }, []);
  return <AdminProvider><Gate /></AdminProvider>;
}
