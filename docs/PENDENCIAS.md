# Pendências

## Impeditivas (bloqueiam a publicação ou a contratação)

| Item | Por quê | Quem resolve |
|---|---|---|
| **Revisão do contrato** ([CONTRATO_REVISAO.md](CONTRATO_REVISAO.md)) | O aceite eletrônico continua bloqueado até o proprietário aprovar o modelo revisado (cláusulas de multa, inadimplência, foro e arrependimento exigem revisão jurídica). | Proprietário + jurídico |
| **Publicação** | Banco do projeto `rastrek-oeste-3` já migrado. Falta o token do Supabase ter as permissões `api_gateway_keys_read`, `auth_config_read` e `auth_config_write` (ou ser um *Personal access token* comum); depois basta rodar `scripts/publicar.sh` de novo. Veja [PUBLICACAO.md](PUBLICACAO.md). | Proprietário |

## Não impeditivas (o sistema funciona com o padrão atual)

- **Logo da Rastrek com textos em curvas** (PDF/SVG/PNG): o site usa o emblema oficial e escreve "Rastrek Oeste" em tipografia própria.
- **Fotos licenciadas dos veículos**: o site usa ilustrações originais por categoria, no estilo sedã compacto, moto street 160, picape cabine dupla e caminhão cabine avançada. Não aparecem marcas nem logos, e todas estão identificadas como ilustrativas. Fotos autorizadas podem ser enviadas por categoria em Catálogo.
- **Descontos por quantidade**: cadastrados e desativados até aprovação.
- **Comissões de divulgadores**: retiradas do cálculo (0%).
