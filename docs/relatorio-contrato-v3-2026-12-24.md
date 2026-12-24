# RASTREK OESTE — Etapa 4: configuração do contrato

**Data:** 24/12/2026
**Commit:** `a6e145e` (branch `claude/tender-johnson-ncrdp2`)
**Migração:** `20261227000100_contract_v3.sql` (aplicada em produção)

**Links:**
- Painel: https://rastrek-oeste-3.netlify.app/admin, em Contratos › Modelos contratuais
- Validação pública: https://rastrek-oeste-3.netlify.app/validar

## Situação

| Item | Estado |
|---|---|
| Minuta enviada | Cadastrada como **v3, rascunho**, sem nenhuma alteração no texto. As versões v1 e v2 foram preservadas. |
| Aprovação | **Bloqueada:** a minuta ainda tem 4 trechos marcados (3 "PENDENTE DE REVISÃO" e o aviso de minuta não aprovada). |
| Contratação real, assinatura definitiva e pagamentos | **Bloqueados.** Banco Efí e e-mail não foram integrados. |
| Dados reais | Os 5 orçamentos reais, os preços, as margens, as categorias inativas e XGS/Marte Track (inativos) não foram alterados. Em produção não existe nenhum contrato. |

## 1. Configuração contratual

A minuta já traz as condições pedidas. Os pontos que dependem de cada cliente são preenchidos automaticamente:

| Condição | Onde aparece |
|---|---|
| Prazo de 12 ou 24 meses; depois, prazo indeterminado sem nova fidelidade | Cláusula 4; `{prazoContrato}` vem do prazo escolhido |
| Instalação inclusa, somente em posto autorizado | Cláusulas 3.1 e 3.2; Termo de Adesão |
| 1ª mensalidade grátis por veículo ativado | Cláusulas 5.4 e 5.5; mesma regra da cobrança do sistema |
| Comodato | Cláusulas 1.2 e 7 |
| Suspensão em 15 dias e rescisão em 60 dias, com notificação | Cláusulas 6.2 e 6.3 |
| Multa de 2% e juros de 1% ao mês | Cláusula 6.1 |
| Guincho Premium até 100 km (motos, carros, caminhonetes e SUVs) | Cláusula 2.2; `{condicoesGuincho}` lista os veículos Premium do cliente |
| Bloqueio gratuito, quando tecnicamente compatível e seguro | Cláusulas 2.4 e 8.7 |
| Central (62) 99972-9028 e e-mail rastrekoeste@gmail.com | Cláusula 9.1 |

## 2. Contrato inteligente (metadados)

**Campos da franquia, todos preservados:** `{nome}`, `{pessoa}`, `{tipoPessoa}`, `{documento}`, `{endereco}`, `{bens}`, `{valorAdesao}`, `{valorTotalMensalidade}`, `{dataVencimento}`, `{dataExtenso}` e os demais.

**Campos novos da minuta:**

| Campo | Como é preenchido |
|---|---|
| `{numeroContrato}` | Código da proposta (ex.: RO-2612-XXXXX) |
| `{prazoContrato}` | 12 ou 24 |
| `{valorTotalDesconto}` | Economia total sobre a tabela convencional, calculada pelo servidor |
| `{primeiroVencimento}` | Regra individual por veículo. O texto não inventa uma data, porque ela depende da ativação de cada veículo. |
| `{valorTotalContrato}` | Adesão + mensalidade × (prazo − 1), igual à proposta |
| `{condicoesGuincho}` | Lista os veículos Premium; os demais ficam como Essencial, sem guincho |
| `{assinaturaEletronica}` | Descrição das evidências que são registradas no aceite |
| `{versaoContrato}` | Versão e nome do modelo |
| `{codigoValidacao}` | Código único no formato XXXX-XXXX-XXXX |

**Regras de preenchimento:**
- **Vencimento no dia 30:** o texto diz "nos meses sem esse dia, no último dia do mês". A versão anterior deixava esse campo vazio para os dias 29 a 31.
- **Dados ausentes:** o sistema nunca preenche um dado que falta. Se faltar um campo obrigatório (nome, documento, endereço, veículos, valores, prazo, vencimento ou código), o contrato **não é gerado** e o painel recebe um aviso.

## 3. Painel administrativo (Contratos)

**Modelos contratuais**
- A lista mostra versão, número de pendências, revisão jurídica e status.
- O editor lista cada trecho pendente com o número da linha.
- Salvar uma versão aprovada cria uma nova versão em rascunho, com número sequencial.

**PDF de demonstração**
- Opções: pessoa física ou jurídica, 12 ou 24 meses, e "4 veículos com planos mistos" ou "frota de 300".
- Usa os preços reais da tabela e um contratante fictício identificado como tal.
- Leva marca d'água "DEMONSTRAÇÃO — SEM VALOR".
- Só o proprietário pode gerar.

**Aprovação**
- Só o proprietário aprova, e só se o texto não tiver nenhuma pendência.
- É obrigatório informar o responsável pela revisão, o registro na OAB, a data e marcar a confirmação.
- O banco grava esses dados junto com a impressão digital (SHA-256) do texto aprovado.
- Não é possível aprovar alterando o status direto no banco: o banco recusa.

**Contratos**
- Botão "Ver" mostra o texto, o código de validação, o SHA-256 e as evidências.
- O PDF sai com certificado; se ainda não houver aceite, sai com a marca "AGUARDANDO ACEITE".

**Imutabilidade**

O banco garante estas regras para todos, inclusive para o próprio servidor:
- versões aprovadas ou arquivadas não podem ser editadas nem excluídas;
- o contrato aceito não pode ter texto, hash, evidências ou código alterados, nem ser excluído (só pode ser cancelado, e o texto é mantido);
- o registro da revisão jurídica não pode ser adulterado.

## 4. Assinatura eletrônica (preparada, continua bloqueada)

**O que é registrado no aceite:**
- link individual da proposta;
- código enviado ao WhatsApp cadastrado;
- documento conferido com o cadastro (do contratante ou do responsável legal da empresa);
- nome informado;
- declaração expressa de concordância;
- data e horário do servidor;
- IP (protegido por hash) e dispositivo;
- SHA-256 do texto, conferido de novo no momento do aceite;
- versão do modelo e código de validação.

**Integridade das evidências**
- As evidências recebem um SHA-256 próprio, calculado de forma reproduzível.
- A página /validar confirma se o código existe, o status, as datas e os hashes, sem mostrar dados pessoais (só as iniciais de quem aceitou).

**Avaliação.** Um clique sozinho não basta. O fluxo combina identificação, documento, código no WhatsApp, declaração expressa e hashes. Mesmo assim, tem limitações:
- não usa certificado ICP-Brasil;
- não envia uma cópia automática por e-mail, porque o provedor de e-mail ainda não está configurado.

A validade jurídica precisa ser confirmada pelo advogado (veja a seção 7).

## 5. Testes

| Teste | Resultado |
|---|---|
| Testes automatizados (Vitest) | **117 de 117 aprovados** (2 novos de ponta a ponta) |
| Segurança do banco (RLS) | **aprovado** (11 verificações novas) |
| TypeScript estrito e build | sem erros |
| Prévia PF e PJ × 12 e 24 meses, planos mistos | aprovado: nenhum campo ausente; valores do texto iguais aos calculados; total = adesão + mensalidade × (prazo − 1); guincho listando 2 veículos Premium |
| Frota de 300 (PJ, 24 meses) | aprovado: 300 veículos listados, 140 Premium, menos de 3 s |
| Jornada PJ, 24 meses, plano misto, vencimento dia 30 | aprovado: número do contrato, CNPJ, prazo, guincho, versão e código preenchidos; hash confere; aceite pelo responsável legal; evidências e hash das evidências conferem |
| Validação pública | aprovado: pendente antes do aceite, aceito depois; sem dados pessoais; código inexistente responde "não encontrado"; código malformado é recusado com erro 422 |
| Permissões | aprovado: o comercial não aprova; o proprietário não aprova sem revisão nem com pendências; aprovação direta no banco é recusada; versão aprovada não é excluída; modelo inserido sempre entra como rascunho |
| Imutabilidade | aprovado: alterar ou excluir contrato aceito é recusado; o código não muda; cancelar preserva o texto |
| Instalação parcial e cobrança por veículo | aprovado (regressão dos testes já existentes) |
| Produção | aprovado: migração aplicada e conferida; a API pública passou nos 21 testes; /api/validar respondeu "não encontrado" ao código inexistente e 422 ao código malformado; a página /validar funciona no celular e no computador, sem erros nem transbordo; a prévia administrativa recusa acesso sem login (401) |

**Não testado nesta etapa:**
- As telas novas do painel não foram abertas com login em produção. Elas passaram no TypeScript e no build, e a lógica por trás delas passou nos testes.
- A geração do PDF de demonstração em produção também não foi testada, porque só o seu login de proprietário tem acesso.

Sugestão: abra Contratos › Modelos contratuais › v3 › "Gerar PDF" e confira.

## 6. Pendências jurídicas (aprovação bloqueada até a revisão)

| Tema | Situação |
|---|---|
| Índice de reajuste e alinhamento do 1º vencimento após o mês grátis (5.7) | marcado na minuta |
| Regulamento do guincho: limites, abrangência, exclusões, horários e km (9.2) | marcado na minuta |
| Multa por cancelamento antecipado e hipóteses de isenção (10.3) | marcado na minuta |
| Multa de 2% e juros de 1%; suspensão e rescisão por inadimplência (6.x) | confirmar com o advogado |
| Proteção de dados: Política de Privacidade complementar (11.5) | confirmar com o advogado |
| Foro de Ibotirama-BA e direitos do consumidor (13.1) | confirmar com o advogado |
| Assinatura eletrônica: suficiência das evidências (12) | confirmar com o advogado |
| Aviso "MINUTA NÃO APROVADA" | retirar somente após a revisão |

**Para liberar a contratação real:**
1. Revisão jurídica.
2. Salvar a versão final sem marcações.
3. Aprovar no painel com os dados da revisão.
4. Configurar o Banco Efí e o e-mail.
5. Retirar o bloqueio de demonstração.
