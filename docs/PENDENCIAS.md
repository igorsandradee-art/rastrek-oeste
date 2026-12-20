# Pendências

## Impeditivas (bloqueiam a publicação ou a contratação)

| Item | Por quê | Quem resolve |
|---|---|---|
| **Revisão do contrato** ([CONTRATO_REVISAO.md](CONTRATO_REVISAO.md)) | O aceite eletrônico continua bloqueado até o proprietário aprovar o modelo revisado (cláusulas de multa, inadimplência, foro e arrependimento exigem revisão jurídica). | Proprietário + jurídico |
| **Arquivos da versão 2.0 e acesso ao Supabase/Netlify atuais** | Para migrar sem perder usuários, dados e endereço é preciso conferir o esquema atual (tabelas com o mesmo nome, como `quotes` e `customers`, podem existir). Sem isso a migração não pode rodar em produção com segurança. | Proprietário: enviar o ZIP da 2.0 e um backup ou export do esquema do Supabase (Database → Backups) |

## Não impeditivas (o sistema funciona com o padrão atual)

- **Logo da Rastrek com textos em curvas** (PDF/SVG/PNG): o site usa o emblema oficial e escreve "Rastrek Oeste" em tipografia própria.
- **Fotos licenciadas dos veículos**: o site usa ilustrações originais por categoria, no estilo sedã compacto, moto street 160, picape cabine dupla e caminhão cabine avançada. Não aparecem marcas nem logos, e todas estão identificadas como ilustrativas. Fotos autorizadas podem ser enviadas por categoria em Catálogo.
- **Descontos por quantidade**: cadastrados e desativados até aprovação.
- **Comissões de divulgadores**: retiradas do cálculo (0%).
