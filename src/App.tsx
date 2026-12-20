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
const AdminApp = lazy(() => import('./admin/AdminApp'));

const Loading = () => <div className="flex min-h-[60vh] items-center justify-center"><Spinner className="size-7" /></div>;

const DEMO = import.meta.env.VITE_DEMO_MODE === 'true';
const DemoBadge = () => (
  <div role="status" className="pointer-events-none fixed bottom-4 left-4 z-[70] max-w-[70vw] rounded-full border border-gold-500/40 bg-black/85 px-3 py-1.5 text-[11px] font-semibold text-gold-300 shadow-lg backdrop-blur sm:text-xs">
    Demonstração · contratação e pagamentos bloqueados
  </div>
);

export default function App() {
  const loc = useLocation();
  useEffect(() => { if (!loc.pathname.startsWith('/admin')) captureAttribution(); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (!loc.hash) window.scrollTo(0, 0); }, [loc.pathname, loc.hash]);
  return (
    <ToastProvider>
      {DEMO && <DemoBadge />}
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
