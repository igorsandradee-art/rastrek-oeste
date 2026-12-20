// Renderização de modelos contratuais com campos dinâmicos {{campo}} e metadados legados {campo} (sistema anterior).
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

/** Metadados do sistema anterior, aceitos como {nome} no texto do contrato. */
export const LEGACY_FIELDS: { key: string; label: string }[] = [
  { key: 'nome', label: 'Nome do cliente' },
  { key: 'nomeUpper', label: 'Nome (maiúsculas)' },
  { key: 'pessoa', label: '"Física" ou "Jurídica"' },
  { key: 'tipoPessoa', label: '"CPF" ou "CNPJ"' },
  { key: 'documento', label: 'CPF/CNPJ' },
  { key: 'endereco', label: 'Endereço completo' },
  { key: 'enderecoUpper', label: 'Endereço (maiúsculas)' },
  { key: 'cidade', label: 'Cidade do cliente' },
  { key: 'uf', label: 'UF do cliente' },
  { key: 'telefone', label: 'Telefone' },
  { key: 'celular', label: 'Celular' },
  { key: 'email', label: 'E-mail' },
  { key: 'valorAdesao', label: 'Valor da adesão (ex.: 200,00)' },
  { key: 'valorMensalidade', label: 'Valor da mensalidade' },
  { key: 'valorTotalMensalidade', label: 'Valor total mensal' },
  { key: 'dataVencimento', label: 'Vencimento das mensalidades' },
  { key: 'dataExtenso', label: 'Data por extenso' },
  { key: 'bens', label: 'Lista de veículos e planos' },
  { key: 'prazoMeses', label: 'Prazo contratado (meses)' },
  { key: 'plano', label: 'Plano (Essencial/Premium)' },
];
const LEGACY_KEYS = new Set(LEGACY_FIELDS.map((f) => f.key));

export type ContractVars = Record<string, string>;

export function renderContract(body: string, vars: ContractVars): { text: string; missing: string[] } {
  const missing: string[] = [];
  const text = body.replace(/\{\{\s*([a-z_.]+)\s*\}\}/gi, (_, k: string) => {
    const v = vars[k];
    if (v == null || v === '') { missing.push(k); return '—'; }
    return v;
  }).replace(/(?<!\{)\{([a-zA-Z]+)\}(?!\})/g, (all, k: string) => {
    if (!LEGACY_KEYS.has(k)) return all;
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
