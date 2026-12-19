import { useState } from 'react';
import { UserPlus } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { api } from '@/lib/api';
import { Button, Field, Input, Modal, Select, Switch, useToast } from '@/components/ui';
import { DataTable, PageHeader, fmtDate, type Col } from '../components';
import { useAdmin, useData, ROLE_LABEL, type Role } from '../ctx';

const ROLE_HELP: Record<Role, string> = { owner: 'Acesso total, preços, custos, contratos e usuários', commercial: 'CRM, orçamentos, validações, catálogo, instalações', financial: 'Pagamentos, comprovantes, custos e relatórios', installer: 'Somente instalações atribuídas' };
export default function Users() {
  const { tenant, session } = useAdmin(); const toast = useToast();
  const [inv, setInv] = useState<{ email: string; role: Role; display_name: string } | null>(null); const [busy, setBusy] = useState(false);
  const { data, loading, reload } = useData(() => supabase.from('tenant_members').select('*').eq('tenant_id', tenant!.id).order('created_at'), [tenant?.id]);
  const invite = async () => {
    setBusy(true);
    try { await api('admin/invite', { auth: true, body: { tenant_id: tenant!.id, ...inv } }); toast('success', 'Convite enviado por e-mail.'); setInv(null); reload(); }
    catch (e: any) { toast('error', e.message); } finally { setBusy(false); }
  };
  const update = async (id: string, patch: any) => { const r = await supabase.from('tenant_members').update(patch).eq('id', id); if (r.error) toast('error', r.error.message); else { toast('success', 'Atualizado'); reload(); } };
  const cols: Col<any>[] = [
    { key: 'email', label: 'Usuário', render: (r) => <div><p className="font-medium">{r.display_name || r.email}</p><p className="text-xs text-ink-400">{r.email}</p></div> },
    { key: 'role', label: 'Perfil', render: (r) => r.user_id === session?.user.id ? ROLE_LABEL[r.role as Role] : (
      <Select className="h-9 w-40 text-sm" value={r.role} onClick={(e) => e.stopPropagation()} onChange={(e) => update(r.id, { role: e.target.value })}>{(Object.keys(ROLE_LABEL) as Role[]).map((k) => <option key={k} value={k}>{ROLE_LABEL[k]}</option>)}</Select>) },
    { key: 'active', label: 'Ativo', render: (r) => r.user_id === session?.user.id ? 'Você' : <Switch checked={r.active} onChange={(v) => update(r.id, { active: v })} /> },
    { key: 'created_at', label: 'Desde', value: (r) => fmtDate(r.created_at) },
  ];
  return (
    <div>
      <PageHeader title="Usuários e permissões" subtitle="Cada usuário acessa somente os dados desta empresa, conforme o perfil." actions={<Button onClick={() => setInv({ email: '', role: 'commercial', display_name: '' })} icon={<UserPlus className="size-4" />}>Convidar</Button>} />
      <DataTable rows={data as any[]} loading={loading} cols={cols} />
      <div className="mt-4 grid gap-2 text-xs text-ink-400 sm:grid-cols-2">{(Object.keys(ROLE_HELP) as Role[]).map((r) => <p key={r}><b className="text-ink-200">{ROLE_LABEL[r]}:</b> {ROLE_HELP[r]}</p>)}</div>
      <Modal open={!!inv} onClose={() => setInv(null)} title="Convidar usuário" footer={<><Button variant="ghost" onClick={() => setInv(null)}>Cancelar</Button><Button loading={busy} onClick={invite}>Enviar convite</Button></>}>
        {inv && <div className="space-y-4">
          <Field label="Nome"><Input value={inv.display_name} onChange={(e) => setInv({ ...inv, display_name: e.target.value })} /></Field>
          <Field label="E-mail"><Input type="email" value={inv.email} onChange={(e) => setInv({ ...inv, email: e.target.value })} /></Field>
          <Field label="Perfil" hint={ROLE_HELP[inv.role]}><Select value={inv.role} onChange={(e) => setInv({ ...inv, role: e.target.value as Role })}>{(Object.keys(ROLE_LABEL) as Role[]).map((k) => <option key={k} value={k}>{ROLE_LABEL[k]}</option>)}</Select></Field>
        </div>}
      </Modal>
    </div>
  );
}
