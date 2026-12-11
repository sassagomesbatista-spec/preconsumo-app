# Plugin PLM Coleção Moda

Integração do Claude com o PLM do escritório (https://plm.colecao.moda), pela API oficial
(`/open-api`, documentação em https://plm.colecao.moda/docs).

Com o plugin instalado, é só pedir em português:

- "Quantas peças da coleção Verão 27 estão em modelagem?"
- "Tira um relatório de todas as peças em andamento com custo e preço, em planilha."
- "Monta uma apresentação da coleção Inverno com as fotos e os preços."
- "Muda o código da peça 1234 para VR27-018" / "Passa essas 5 peças para a etapa Aprovação."
  → o Claude mostra o antes → depois e só altera depois que você aprovar.

## O que tem dentro

| Parte | Função |
|---|---|
| `server/index.mjs` | Servidor MCP (Node 18+, sem dependências) com 4 ferramentas: buscar endpoints, consultar, relatório de peças (CSV) e alterar (com confirmação obrigatória). |
| `server/openapi.json` | Cópia da documentação oficial da API, para o Claude achar o endpoint certo. |
| `skills/plm-colecao-moda` | Instruções de uso: vocabulário, regras de alteração, roteiro de relatórios e apresentações. |

## 1. Gerar o token

No backoffice do PLM, crie um **token de integração** (o PLM chama de *integration token*;
é um token JWT usado como `Authorization: Bearer ...`). Se não achar a opção, peça ao suporte
do Coleção Moda um token para a Open API.

## 2. Instalar

**Claude Code no computador:**

```bash
export PLM_TOKEN="cole-o-token-aqui"   # ou coloque no ~/.zshrc / ~/.bashrc
```

Depois, dentro do Claude Code:

```
/plugin marketplace add <pasta-ou-repositório-deste-plugin>
/plugin install plm-colecao-moda@sgo-plm
```

**Claude Code na nuvem (claude.ai/code):** em vez de `PLM_TOKEN`, cadastre o token como
segredo de rede do host `plm.colecao.moda` no ambiente (o proxy injeta o token). Libere também
o host `plm.colecao.moda` na rede do ambiente.

## Arquivos gerados

Relatórios e respostas grandes são salvos em `plm-exports/` na pasta onde o Claude está
trabalhando (mude com a variável `PLM_OUTPUT_DIR`).
