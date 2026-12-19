import { useState } from 'react';
import { Plus } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { Button, Field, Input, Modal, Notice, Select, useToast } from '@/components/ui';
import { DataTable, PageHeader, fmtDate, type Col } from '../components';
import { useAdmin, useData } from '../ctx';

export default function Platform() {
  const { refreshTenants } = useAdmin(); const toast = useToast();
  const [form, setForm] = useState<any>(null); const [domain, setDomain] = useState<{ tenant_id: string; domain: string } | null>(null); const [busy, setBusy] = useState(false);
  const { data, loading, reload } = useData(() => supabase.from('tenants').select('*, domains:tenant_domains(domain)').order('created_at'), []);
  const create = async () => {
    if (!/^[a-z0-9-]{3,40}$/.test(form.slug) || !/^[A-Z]{2,4}$/.test(form.code_prefix)) return toast('error', 'Identificador (minúsculas/hífen) e prefixo (2–4 letras maiúsculas) inválidos');
    setBusy(true);
    const t = await supabase.from('tenants').insert({ slug: form.slug, name: form.name, code_prefix: form.code_prefix, status: 'inactive' }).select('id').single();
    if (t.error) { setBusy(false); return toast('error', t.error.message); }
    const [a, b] = await Promise.all([supabase.from('tenant_settings').insert({ tenant_id: t.data.id, brand_name: form.name }), supabase.from('tenant_costs').insert({ tenant_id: t.data.id })]);
    setBusy(false); if (a.error || b.error) return toast('error', (a.error ?? b.error)!.message);
    toast('success', 'Empresa criada (inativa). Configure catálogo, preços e convide o proprietário antes de ativar.'); setForm(null); reload(); refreshTenants();
  };
  const setStatus = async (id: string, status: string) => { const r = await supabase.from('tenants').update({ status }).eq('id', id); if (r.error) toast('error', r.error.message); else { reload(); refreshTenants(); } };
  const addDomain = async () => { const r = await supabase.from('tenant_domains').insert({ tenant_id: domain!.tenant_id, domain: domain!.domain.toLowerCase().trim() }); if (r.error) toast('error', r.error.message); else { toast('success', 'Domínio vinculado. Configure-o também no Netlify.'); setDomain(null); reload(); } };
  const cols: Col<any>[] = [
    { key: 'name', label: 'Empresa' }, { key: 'slug', label: 'Identificador' }, { key: 'code_prefix', label: 'Prefixo' },
    { key: 'domains', label: 'Domínios', value: (r) => (r.domains ?? []).map((d: any) => d.domain).join(', ') },
    { key: 'created_at', label: 'Criada', value: (r) => fmtDate(r.created_at) },
    { key: 'status', label: 'Status', render: (r) => <Select className="h-9 w-36 text-sm" value={r.status} onClick={(e) => e.stopPropagation()} onChange={(e) => setStatus(r.id, e.target.value)}><option value="active">Ativa</option><option value="inactive">Inativa</option><option value="suspended">Suspensa</option></Select> },
    { key: 'act', label: '', sortable: false, render: (r) => <Button size="sm" variant="dark" onClick={(e) => { e.stopPropagation(); setDomain({ tenant_id: r.id, domain: '' }); }}>+ Domínio</Button> },
  ];
  return (
    <div>
      <PageHeader title="Plataforma (superadmin)" subtitle="Empresas franqueadas isoladas por tenant. Cobrança SaaS e white-label completos ficam para fase futura." actions={<Button onClick={() => setForm({ name: '', slug: '', code_prefix: '' })} icon={<Plus className="size-4" />}>Nova empresa</Button>} />
      <Notice className="mb-4" tone="warn">Comercialização para outros franqueados depende dos direitos de uso da marca Rastrek e das regras da franquia.</Notice>
      <DataTable rows={data as any[]} loading={loading} cols={cols} />
      <Modal open={!!form} onClose={() => setForm(null)} title="Nova empresa" footer={<><Button variant="ghost" onClick={() => setForm(null)}>Cancelar</Button><Button loading={busy} onClick={create}>Criar</Button></>}>
        {form && <div className="space-y-4">
          <Field label="Nome"><Input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></Field>
          <Field label="Identificador (url)" hint="ex.: rastrek-vitoria"><Input value={form.slug} onChange={(e) => setForm({ ...form, slug: e.target.value.toLowerCase() })} /></Field>
          <Field label="Prefixo dos códigos" hint="ex.: RV"><Input maxLength={4} value={form.code_prefix} onChange={(e) => setForm({ ...form, code_prefix: e.target.value.toUpperCase() })} /></Field>
        </div>}
      </Modal>
      <Modal open={!!domain} onClose={() => setDomain(null)} title="Vincular domínio" footer={<Button onClick={addDomain}>Vincular</Button>}>
        {domain && <Field label="Domínio" hint="ex.: rastrekvitoria.com.br"><Input value={domain.domain} onChange={(e) => setDomain({ ...domain, domain: e.target.value })} /></Field>}
      </Modal>
    </div>
  );
}
