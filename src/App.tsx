import { lazy, Suspense, useEffect } from 'react';
import { Routes, Route, useLocation } from 'react-router-dom';
import { ToastProvider, Spinner } from './components/ui';
import { ConfigProvider } from './lib/config';
import { captureAttribution } from './lib/tracking';
import Landing from './pages/public/Landing';

const Simulator = lazy(() => import('./pages/public/Simulator'));
const ProposalPage = lazy(() => import('./pages/public/Proposal'));
const Institutional = lazy(() => import('./pages/public/Institutional'));
const Privacy = lazy(() => import('./pages/public/Privacy'));
const PresentationPage = lazy(() => import('./pages/public/Presentation'));
const Validate = lazy(() => import('./pages/public/Validate'));
const AdminApp = lazy(() => import('./admin/AdminApp'));

const Loading = () => <div className="flex min-h-[60vh] items-center justify-center"><Spinner className="size-7" /></div>;

const DEMO = import.meta.env.VITE_DEMO_MODE === 'true';
const DemoBadge = ({ raised, admin }: { raised?: boolean; admin?: boolean }) => (
  <div role="status" className={`pointer-events-none fixed z-40 ${raised ? 'bottom-24' : 'bottom-3'} ${admin ? 'right-3 sm:right-4 sm:left-auto' : 'left-3 sm:left-4'} rounded-full border border-gold-500/40 bg-black/85 px-2.5 py-1 text-[10px] font-semibold text-gold-300 shadow-lg backdrop-blur ${raised ? '' : 'sm:bottom-4'} sm:px-3 sm:py-1.5 sm:text-xs`}>
    Demonstração<span className="hidden sm:inline"> · contratação e pagamentos bloqueados</span>
  </div>
);

export default function App() {
  const loc = useLocation();
  useEffect(() => { if (!loc.pathname.startsWith('/admin')) captureAttribution(); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (!loc.hash) window.scrollTo(0, 0); }, [loc.pathname, loc.hash]);
  // Título por página e páginas privadas (proposta, painel) fora dos buscadores.
  useEffect(() => {
    const p = loc.pathname;
    const titles: Record<string, string> = { '/simular': 'Simule seu orçamento', '/institucional': 'Institucional', '/privacidade': 'Política de privacidade', '/apresentacao': 'Apresentação' };
    if (!p.startsWith('/admin')) document.title = p.startsWith('/p/') ? 'Sua proposta — Rastrek Oeste' : titles[p] ? `${titles[p]} — Rastrek Oeste` : 'Rastrek Oeste — Rastreamento veicular em Ibotirama e região';
    let m = document.querySelector<HTMLMetaElement>('meta[name="robots"]');
    if (!m) { m = document.createElement('meta'); m.name = 'robots'; document.head.appendChild(m); }
    m.content = p.startsWith('/p/') || p.startsWith('/admin') ? 'noindex, nofollow' : 'index, follow';
  }, [loc.pathname]);
  return (
    <ToastProvider>
      {DEMO && <DemoBadge raised={loc.pathname === '/simular' || loc.pathname.startsWith('/p/')} admin={loc.pathname.startsWith('/admin')} />}
      <Suspense fallback={<Loading />}>
        <Routes>
          <Route path="/admin/*" element={<AdminApp />} />
          <Route path="*" element={
            <ConfigProvider>
              <Suspense fallback={<Loading />}>
                <Routes>
                  <Route path="/" element={<Landing />} />
                  <Route path="/simular" element={<Simulator />} />
                  <Route path="/p/:token" element={<ProposalPage />} />
                  <Route path="/institucional" element={<Institutional />} />
                  <Route path="/privacidade" element={<Privacy />} />
                  <Route path="/validar" element={<Validate />} />
                  <Route path="/validar/:code" element={<Validate />} />
                  <Route path="/apresentacao" element={<PresentationPage />} />
                  <Route path="*" element={<Landing />} />
                </Routes>
              </Suspense>
            </ConfigProvider>
          } />
        </Routes>
      </Suspense>
    </ToastProvider>
  );
}
