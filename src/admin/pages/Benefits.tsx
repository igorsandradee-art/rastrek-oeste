import { useState } from 'react';
import { Segmented } from '@/components/ui';
import { CrudPage, fmtDate, moneyCell } from '../components';

const SCOPES = [{ value: 'essencial', label: 'Essencial' }, { value: 'premium', label: 'Premium' }, { value: 'campaign', label: 'Campanha' }, { value: 'general', label: 'Geral' }];
const ICONS = ['wrench', 'gift', 'lock', 'package', 'badge-check', 'calendar', 'map-pin', 'smartphone', 'signal', 'shield', 'check', 'truck', 'star'].map((v) => ({ value: v, label: v }));

export default function Benefits() {
  const [tab, setTab] = useState<'benefits' | 'faq' | 'campaigns'>('benefits');
  return (
    <div>
      <Segmented className="mb-6" value={tab} onChange={setTab} options={[{ value: 'benefits', label: 'Benefícios' }, { value: 'campaigns', label: 'Campanhas' }, { value: 'faq', label: 'FAQ' }]} />
      {tab === 'benefits' && <CrudPage table="benefits" title="Benefícios" editRoles={['owner', 'commercial']} defaults={{ active: true, scope: 'essencial', sort: 10 }}
        subtitle="Não divulgue recursos sem confirmação técnica (histórico de rotas, cerca virtual, alertas). Marque como condicional quando depender de confirmação."
        filters={[{ key: 'scope', label: 'Escopo', options: SCOPES }]}
        fields={[{ key: 'title', label: 'Título', type: 'text', required: true }, { key: 'scope', label: 'Escopo', type: 'select', options: SCOPES, required: true }, { key: 'description', label: 'Descrição', type: 'textarea' },
          { key: 'conditional', label: 'Condicional', type: 'bool' }, { key: 'condition_note', label: 'Condição exibida', type: 'text' }, { key: 'icon', label: 'Ícone', type: 'select', options: ICONS },
          { key: 'sort', label: 'Ordem', type: 'number' }, { key: 'active', label: 'Ativo', type: 'bool' }]}
        cols={[{ key: 'title', label: 'Benefício' }, { key: 'scope', label: 'Escopo', value: (r: any) => SCOPES.find((s) => s.value === r.scope)?.label ?? r.scope }, { key: 'conditional', label: 'Condicional', value: (r: any) => (r.conditional ? r.condition_note || 'Sim' : 'Não') }, { key: 'active', label: 'Status', value: (r: any) => (r.active ? 'Ativo' : 'Inativo') }]} />}
      {tab === 'campaigns' && <CrudPage table="campaigns" title="Campanhas" order="created_at" editRoles={['owner']} defaults={{ active: true }}
        subtitle="Campanha ativa e vigente aparece no site e nas propostas. Limites financeiros são controlados pelos descontos vinculados."
        fields={[{ key: 'name', label: 'Nome', type: 'text', required: true }, { key: 'headline', label: 'Chamada', type: 'text' }, { key: 'description', label: 'Descrição', type: 'textarea' },
          { key: 'starts_at', label: 'Início', type: 'datetime' }, { key: 'ends_at', label: 'Fim', type: 'datetime' }, { key: 'budget_cents', label: 'Limite financeiro', type: 'money', nullable: true },
          { key: 'max_contracts', label: 'Limite de contratos', type: 'number' }, { key: 'active', label: 'Ativa', type: 'bool' }]}
        cols={[{ key: 'name', label: 'Campanha' }, { key: 'starts_at', label: 'Início', value: (r: any) => fmtDate(r.starts_at) }, { key: 'ends_at', label: 'Fim', value: (r: any) => fmtDate(r.ends_at) }, { key: 'budget_cents', label: 'Limite', render: moneyCell('budget_cents'), value: (r: any) => r.budget_cents }, { key: 'active', label: 'Status', value: (r: any) => (r.active ? 'Ativa' : 'Inativa') }]} />}
      {tab === 'faq' && <CrudPage table="faqs" title="Perguntas frequentes" editRoles={['owner', 'commercial']} defaults={{ active: true, sort: 10 }}
        fields={[{ key: 'question', label: 'Pergunta', type: 'text', required: true, full: true }, { key: 'answer', label: 'Resposta', type: 'textarea', required: true }, { key: 'sort', label: 'Ordem', type: 'number' }, { key: 'active', label: 'Ativa', type: 'bool' }]}
        cols={[{ key: 'question', label: 'Pergunta' }, { key: 'active', label: 'Status', value: (r: any) => (r.active ? 'Ativa' : 'Inativa') }]} />}
    </div>
  );
}
