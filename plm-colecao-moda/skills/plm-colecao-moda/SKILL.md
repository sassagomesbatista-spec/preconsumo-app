---
name: plm-colecao-moda
description: Use sempre que a Samanta falar do PLM, do plm.colecao.moda, de peças/produtos da coleção, coleções, etapas (desenvolvimento, modelagem, piloto, aprovação), fichas técnicas, tecidos/aviamentos cadastrados, fornecedores, custo/preço/markup das peças, pedidos de produção — e pedir para consultar, alterar, tirar relatório, fazer planilha, resumo, dashboard ou montar apresentação com esses dados.
---

# PLM Coleção Moda

Os dados vêm da API oficial do PLM (`https://plm.colecao.moda/open-api`), pelas ferramentas
do servidor MCP `plm-colecao-moda`:

| Ferramenta | Para quê |
|---|---|
| `plm_buscar_endpoints` | Descobrir o endpoint certo e o formato do corpo (documentação oficial embutida). |
| `plm_consultar` | Qualquer leitura (GET). Respostas grandes vão para `plm-exports/*.json`. |
| `plm_relatorio_pecas` | Relatório de peças em CSV (`;`, abre no Excel) + totais por coleção/etapa/status/fornecedor. |
| `plm_alterar` | POST/PUT/DELETE — muda dados reais. Exige `confirmado: true`. |

## Vocabulário (API → tela do PLM)

product = peça · collection = coleção · brand = marca · stage = etapa · product-stage = etapa da peça ·
input-material = tecido (fabric) / aviamento (trimming) · supplier = fornecedor · variant = variante (cor) ·
print = estampa · booking = reserva de material · custom field = campo customizado · order = pedido.

## Como trabalhar

1. **Descobrir IDs primeiro.** Filtros usam IDs, não nomes. Comece por `plm_consultar` em `/brands`,
   `/collections` (status `in_progress` para as coleções ativas) e `/stages`, e traduza o que a Samanta
   disse ("coleção Verão 27", "peças em modelagem") para IDs.
2. **Leituras:** livres, sem pedir permissão. Em `/products`, prefira `plm_relatorio_pecas` para listas;
   use `parametros.fields = "id"` quando só precisar contar/identificar peças.
3. **Alterações (regra fixa):**
   - Confira o endpoint com `plm_buscar_endpoints` (detalhes) — os corpos variam.
   - Leia o estado atual das peças afetadas.
   - Mostre uma tabela **antes → depois** (código, nome, campo, valor atual, valor novo) e pergunte.
   - Só então chame `plm_alterar` com `confirmado: true`. Uma aprovação vale só para aquela alteração.
   - Endpoints marcados "(async)" devolvem um job: confira com `plm_consultar` em `/jobs/<id>` e depois
     releia as peças para confirmar.
   - Cancelar peça (`DELETE /products/{id}`), limpar reservas e mexer em hierarquia de campos
     customizados são irreversíveis na prática: avise isso explicitamente.
4. **Relatórios:** rode `plm_relatorio_pecas` com os filtros, depois entregue no formato pedido —
   planilha (skill xlsx ou Google Sheets), documento, ou dashboard (artifact). Sempre diga quantas peças
   entraram e quais filtros foram usados. Nunca invente números: só o que veio da API.
5. **Apresentações:** use o CSV/JSON do relatório. Imagens das peças: `images[].url` no JSON completo
   (URLs assinadas expiram; para uma URL nova use `/products/{id}/images/{image_id}`). Monte no Canva
   (ferramentas Canva) ou em slides/pptx, conforme a Samanta preferir. Estrutura sugerida para
   apresentação de coleção: capa → números da coleção (peças, por categoria/etapa, custo e preço
   médios) → uma página por peça ou grade de peças com imagem, código, nome, cores, tecido, preço →
   pendências (peças atrasadas: `prazo` < hoje e status ≠ concluída).

## Erros comuns

- `401 Unauthorized`: token de integração ausente/expirado. Ele é gerado no backoffice do PLM e
  configurado como `PLM_TOKEN` (ou, na nuvem do Claude Code, como segredo de rede do host
  `plm.colecao.moda`).
- Listas na query: passe arrays (`{"collections":[12,13]}`); o servidor converte para `collections[]=12`.
