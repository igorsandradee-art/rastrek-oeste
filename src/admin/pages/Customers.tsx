import { useState } from 'react';
import { Plus, ShieldOff } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { Button, Modal, useToast } from '@/components/ui';
import { fmtDoc, fmtPhone, onlyDigits, isCPF, isCNPJ } from '@/shared/validators';
import { DataTable, PageHeader, StatusBadge, FieldInput, statusText, type Col, type FieldDef } from '../components';
import { useAdmin, useData } from '../ctx';
import { CustomerSheet } from './Operations';

const FIELDS: FieldDef[] = [
  { key: 'person_type', label: 'Tipo', type: 'select', options: [{ value: 'pf', label: 'Pessoa física' }, { value: 'pj', label: 'Pessoa jurídica' }], required: true },
  { key: 'name', label: 'Nome / razão social', type: 'text', required: true }, { key: 'trade_name', label: 'Nome fantasia', type: 'text' },
  { key: 'document', label: 'CPF/CNPJ (somente números)', type: 'text' }, { key: 'responsible_name', label: 'Responsável legal', type: 'text' },
  { key: 'responsible_document', label: 'CPF do responsável', type: 'text' }, { key: 'birth_date', label: 'Nascimento', type: 'date' },
  { key: 'gender', label: 'Gênero', type: 'select', options: [{ value: 'feminino', label: 'Feminino' }, { value: 'masculino', label: 'Masculino' }, { value: 'outro', label: 'Outro' }, { value: 'nao_informar', label: 'Prefiro não informar' }] },
  { key: 'email', label: 'E-mail', type: 'text' }, { key: 'phone', label: 'Celular', type: 'text' }, { key: 'landline', label: 'Telefone fixo', type: 'text' }, { key: 'country', label: 'País', type: 'text' },
  { key: 'address_zip', label: 'CEP', type: 'text' }, { key: 'address_street', label: 'Endereço', type: 'text' }, { key: 'address_number', label: 'Número', type: 'text' },
  { key: 'address_complement', label: 'Complemento', type: 'text' }, { key: 'address_district', label: 'Bairro', type: 'text' }, { key: 'address_city', label: 'Cidade', type: 'text' },
  { key: 'address_state', label: 'UF', type: 'text' }, { key: 'notes', label: 'Anotações', type: 'textarea' },
];

export default function Customers() {
  const { tenant, can } = useAdmin(); const toast = useToast();
  const [edit, setEdit] = useState<any>(null); const [busy, setBusy] = useState(false);
  const { data, loading, reload } = useData(() => supabase.from('customers').select('*').eq('tenant_id', tenant!.id).order('created_at', { ascending: false }).limit(5000), [tenant?.id]);
  const save = async () => {
    const doc = onlyDigits(edit.document);
    if (doc && !(doc.length === 11 ? isCPF(doc) : isCNPJ(doc))) return toast('error', 'CPF/CNPJ inválido');
    setBusy(true);
    const payload: any = { tenant_id: tenant!.id }; FIELDS.forEach((f) => (payload[f.key] = edit[f.key] ?? null)); payload.document = doc || null;
    const r = edit.id ? await supabase.from('customers').update(payload).eq('id', edit.id) : await supabase.from('customers').insert(payload);
    setBusy(false);
    if (r.error) return toast('error', r.error.message.includes('customers_document_uq') ? 'Já existe cliente com este documento.' : r.error.message);
    toast('success', 'Cliente salvo'); setEdit(null); reload();
  };
  const anonymize = async () => {
    if (!confirm('Anonimizar os dados pessoais deste cliente (LGPD)? Registros contratuais e financeiros obrigatórios são preservados.')) return;
    const r = await supabase.rpc('staff_anonymize_customer', { p_customer: edit.id });
    if (r.error) toast('error', r.error.message); else { toast('success', 'Dados anonimizados'); setEdit(null); reload(); }
  };
  const cols: Col<any>[] = [
    { key: 'name', label: 'Cliente', render: (r) => <div><p className="font-medium">{r.name}</p>{r.trade_name && <p className="text-xs text-ink-400">{r.trade_name}</p>}</div> },
    { key: 'person_type', label: 'Tipo', value: (r) => r.person_type.toUpperCase() },
    { key: 'document', label: 'Documento', value: (r) => fmtDoc(r.document) },
    { key: 'phone', label: 'Telefone', value: (r) => fmtPhone(r.phone) },
    { key: 'address_city', label: 'Cidade', value: (r) => [r.address_city, r.address_state].filter(Boolean).join('/') },
    { key: 'status', label: 'Status', value: (r) => statusText('client_status', r.status), render: (r) => <StatusBadge group="client_status" value={r.status} /> },
    { key: 'ed', label: '', sortable: false, render: (r) => <button className="rounded-lg px-2 py-1 text-xs text-gold-300 hover:underline" onClick={(e) => { e.stopPropagation(); setEdit({ ...r }); }}>Editar</button> },
  ];
  const [sheet, setSheet] = useState<any | null>(null);
  return (
    <div>
      <PageHeader title="Clientes" subtitle="Pessoas físicas e jurídicas. Cadastros são criados automaticamente na contratação." actions={can('owner', 'commercial') && <Button onClick={() => setEdit({ person_type: 'pf' })} icon={<Plus className="size-4" />}>Novo cliente</Button>} />
      <DataTable rows={data} loading={loading} cols={cols} onRow={(r) => setSheet(r)} exportName="clientes" searchKeys={['name', 'trade_name', 'document', 'phone', 'email', 'address_city']}
        filters={[{ key: 'person_type', label: 'Tipo', options: [{ value: 'pf', label: 'PF' }, { value: 'pj', label: 'PJ' }] }, { key: 'status', label: 'Status', options: [{ value: 'lead', label: 'Lead' }, { value: 'contracting', label: 'Contratando' }, { value: 'active', label: 'Ativo' }, { value: 'inactive', label: 'Inativo' }] }]} />
      <Modal open={!!edit} onClose={() => setEdit(null)} title={edit?.id ? edit.name : 'Novo cliente'} wide
        footer={<>{edit?.id && can('owner') && !edit.anonymized_at && <Button variant="ghost" className="mr-auto" onClick={anonymize} icon={<ShieldOff className="size-4" />}>Anonimizar (LGPD)</Button>}
          <Button variant="ghost" onClick={() => setEdit(null)}>Fechar</Button>{can('owner', 'commercial') && <Button loading={busy} onClick={save}>Salvar</Button>}</>}>
        {edit && <div className="grid gap-4 sm:grid-cols-3">{FIELDS.map((f) => <div key={f.key} className={f.type === 'textarea' ? 'sm:col-span-3' : ''}><FieldInput f={f} value={edit[f.key]} onChange={(v) => setEdit({ ...edit, [f.key]: v })} /></div>)}</div>}
      </Modal>
      {sheet && <CustomerSheet c={sheet} onClose={() => setSheet(null)} onEdit={() => { setEdit({ ...sheet }); setSheet(null); }} />}
    </div>
  );
}
