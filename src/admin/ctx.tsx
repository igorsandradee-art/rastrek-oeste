import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import type { Session } from '@supabase/supabase-js';
import { supabase } from '@/lib/supabase';

export type Role = 'owner' | 'commercial' | 'financial' | 'installer';
export interface TenantRef { id: string; name: string; slug: string; role: Role }
interface Ctx {
  session: Session | null; ready: boolean; tenants: TenantRef[]; tenant: TenantRef | null; isPlatform: boolean;
  setTenantId: (id: string) => void; can: (...roles: Role[]) => boolean; refreshTenants: () => Promise<void>;
}
const AdminCtx = createContext<Ctx>(null as any);
export const useAdmin = () => useContext(AdminCtx);
export const ROLE_LABEL: Record<Role, string> = { owner: 'Proprietário', commercial: 'Comercial', financial: 'Financeiro', installer: 'Instalador' };

export function AdminProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [ready, setReady] = useState(false);
  const [tenants, setTenants] = useState<TenantRef[]>([]);
  const [isPlatform, setIsPlatform] = useState(false);
  const [tenantId, setTenantIdState] = useState<string | null>(localStorage.getItem('rk_admin_tenant'));

  const refreshTenants = useCallback(async () => {
    const { data: s } = await supabase.auth.getSession();
    if (!s.session) { setTenants([]); return; }
    const uid = s.session.user.id;
    const [pa, mem] = await Promise.all([
      supabase.from('platform_admins').select('user_id').eq('user_id', uid).maybeSingle(),
      supabase.from('tenant_members').select('role,active,tenant:tenants(id,name,slug)').eq('user_id', uid).eq('active', true),
    ]);
    const platform = !!pa.data;
    setIsPlatform(platform);
    let list: TenantRef[] = (mem.data ?? []).filter((m: any) => m.tenant).map((m: any) => ({ id: m.tenant.id, name: m.tenant.name, slug: m.tenant.slug, role: m.role }));
    if (platform) {
      const all = await supabase.from('tenants').select('id,name,slug').order('name');
      list = (all.data ?? []).map((t: any) => list.find((x) => x.id === t.id) ?? { ...t, role: 'owner' as Role });
    }
    setTenants(list);
  }, []);

  useEffect(() => {
    supabase.auth.getSession().then(async ({ data }) => { setSession(data.session); if (data.session) await refreshTenants(); setReady(true); });
    const { data: sub } = supabase.auth.onAuthStateChange((_e, s) => { setSession(s); if (s) refreshTenants(); else setTenants([]); });
    return () => sub.subscription.unsubscribe();
  }, [refreshTenants]);

  const tenant = tenants.find((t) => t.id === tenantId) ?? tenants[0] ?? null;
  const setTenantId = (id: string) => { localStorage.setItem('rk_admin_tenant', id); setTenantIdState(id); };
  const can = (...roles: Role[]) => !!tenant && (isPlatform || roles.includes(tenant.role));
  return <AdminCtx.Provider value={{ session, ready, tenants, tenant, isPlatform, setTenantId, can, refreshTenants }}>{children}</AdminCtx.Provider>;
}

/** Busca simples com recarga. */
export function useData<T>(fn: () => PromiseLike<{ data: T | null; error: any }>, deps: unknown[]) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const load = useCallback(async () => {
    setLoading(true);
    const r = await fn();
    if (r.error) setError(r.error.message ?? String(r.error)); else { setData(r.data); setError(null); }
    setLoading(false);
  }, deps); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { load(); }, [load]);
  return { data, error, loading, reload: load, setData };
}
