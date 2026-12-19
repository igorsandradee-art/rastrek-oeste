// Renderização de modelos contratuais com campos dinâmicos {{campo}}.
export const CONTRACT_FIELDS: { key: string; label: string }[] = [
  { key: 'empresa.nome', label: 'Empresa — razão social' },
  { key: 'empresa.documento', label: 'Empresa — CNPJ' },
  { key: 'empresa.endereco', label: 'Empresa — endereço' },
  { key: 'contratante.nome', label: 'Contratante — nome/razão social' },
  { key: 'contratante.fantasia', label: 'Contratante — nome fantasia' },
  { key: 'contratante.documento', label: 'Contratante — CPF/CNPJ' },
  { key: 'contratante.responsavel', label: 'Responsável legal' },
  { key: 'contratante.responsavel_documento', label: 'CPF do responsável' },
  { key: 'contratante.endereco', label: 'Contratante — endereço' },
  { key: 'contratante.telefone', label: 'Contratante — telefone' },
  { key: 'contratante.email', label: 'Contratante — e-mail' },
  { key: 'plano.nome', label: 'Plano' },
  { key: 'plano.prazo', label: 'Prazo (meses)' },
  { key: 'plano.adesao', label: 'Adesão total' },
  { key: 'plano.mensalidade', label: 'Mensalidade total' },
  { key: 'plano.total_contrato', label: 'Valor total do contrato' },
  { key: 'veiculos.lista', label: 'Lista de veículos' },
  { key: 'veiculos.quantidade', label: 'Quantidade de veículos' },
  { key: 'beneficios', label: 'Benefícios' },
  { key: 'proposta.codigo', label: 'Código da proposta' },
  { key: 'data', label: 'Data de emissão' },
];

export type ContractVars = Record<string, string>;

export function renderContract(body: string, vars: ContractVars): { text: string; missing: string[] } {
  const missing: string[] = [];
  const text = body.replace(/\{\{\s*([a-z_.]+)\s*\}\}/gi, (_, k: string) => {
    const v = vars[k];
    if (v == null || v === '') { missing.push(k); return '—'; }
    return v;
  });
  return { text, missing: [...new Set(missing)] };
}

export async function sha256Hex(text: string | ArrayBuffer | Uint8Array): Promise<string> {
  const data = typeof text === 'string' ? new TextEncoder().encode(text) : text instanceof Uint8Array ? text : new Uint8Array(text);
  const buf = await crypto.subtle.digest('SHA-256', data as BufferSource);
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}
