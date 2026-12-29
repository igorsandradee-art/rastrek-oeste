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
  { key: 'pagamento.forma', label: 'Forma de pagamento' },
  { key: 'pagamento.condicoes', label: 'Condições de cobrança (recorrência, vencimento, 1ª grátis)' },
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
  { key: 'formaPagamento', label: 'Forma de pagamento' },
  { key: 'condicoesPagamento', label: 'Condições de cobrança' },
  { key: 'valorMensalidade', label: 'Valor da mensalidade' },
  { key: 'valorTotalMensalidade', label: 'Valor total mensal' },
  { key: 'dataVencimento', label: 'Vencimento das mensalidades' },
  { key: 'dataExtenso', label: 'Data por extenso' },
  { key: 'bens', label: 'Lista de veículos e planos' },
  { key: 'prazoMeses', label: 'Prazo contratado (meses)' },
  { key: 'plano', label: 'Plano (Essencial/Premium)' },
  { key: 'numeroContrato', label: 'Número do contrato' },
  { key: 'prazoContrato', label: 'Prazo inicial (meses)' },
  { key: 'valorTotalDesconto', label: 'Economia total sobre a tabela convencional' },
  { key: 'primeiroVencimento', label: 'Primeiro vencimento (regra por veículo)' },
  { key: 'valorTotalContrato', label: 'Valor total do período contratado' },
  { key: 'condicoesGuincho', label: 'Assistência guincho (veículos Premium)' },
  { key: 'assinaturaEletronica', label: 'Registro do aceite eletrônico' },
  { key: 'versaoContrato', label: 'Versão do modelo contratual' },
  { key: 'codigoValidacao', label: 'Código de validação' },
];
/** Marcações que impedem aprovar o modelo (mesma regra do banco: template_has_pending). */
export const PENDING_RE = /(\[PENDENTE|PENDENTE DE REVIS|MINUTA NÃO APROVADA|NÃO UTILIZAR PARA CONTRATA)/i;
export const pendingMarks = (body: string) => body.split('\n').map((l, i) => ({ line: i + 1, text: l.trim() })).filter((l) => PENDING_RE.test(l.text));
/** Campos sem os quais o contrato não é gerado (nunca se inventa dado ausente). */
export const REQUIRED_FIELDS = ['nome', 'documento', 'endereco', 'bens', 'valorAdesao', 'valorTotalMensalidade', 'prazoContrato', 'prazoMeses', 'dataVencimento',
  'codigoValidacao', 'numeroContrato', 'contratante.nome', 'contratante.documento', 'contratante.endereco', 'veiculos.lista', 'plano.prazo'];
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

/** JSON canônico (chaves ordenadas), base do hash das evidências: reprodutível mesmo após o banco reordenar o jsonb. */
export const canonicalJson = (v: unknown): string =>
  Array.isArray(v) ? `[${v.map(canonicalJson).join(',')}]`
    : v && typeof v === 'object' ? `{${Object.keys(v as object).sort().map((k) => `${JSON.stringify(k)}:${canonicalJson((v as any)[k])}`).join(',')}}`
      : JSON.stringify(v ?? null);
