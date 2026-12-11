#!/usr/bin/env node
// Servidor MCP (stdio, sem dependências) para a API do PLM Coleção Moda.
// Token: variável PLM_TOKEN (Bearer). Base: PLM_BASE_URL (padrão https://plm.colecao.moda).

import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createInterface } from "node:readline";

const HERE = dirname(fileURLToPath(import.meta.url));
const BASE = (process.env.PLM_BASE_URL || "https://plm.colecao.moda").replace(/\/$/, "");
const TOKEN = process.env.PLM_TOKEN || "";
const OUT_DIR = process.env.PLM_OUTPUT_DIR || join(process.cwd(), "plm-exports");
const INLINE_LIMIT = 40_000; // acima disso, salva em arquivo e devolve só um resumo

let SPEC = null;
const spec = () => (SPEC ??= JSON.parse(readFileSync(join(HERE, "openapi.json"), "utf8")));

// ---------------------------------------------------------------- HTTP

function normPath(p) {
  p = String(p || "").trim();
  if (/^https?:\/\//.test(p)) throw new Error("Use só o caminho (ex.: /products), não a URL completa.");
  if (!p.startsWith("/")) p = "/" + p;
  if (!p.startsWith("/open-api/")) p = "/open-api" + p;
  return p;
}

function encodeQuery(params = {}) {
  const parts = [];
  const add = (k, v) => parts.push(`${encodeURIComponent(k)}=${encodeURIComponent(String(v))}`);
  for (const [k, v] of Object.entries(params)) {
    if (v === undefined || v === null || v === "") continue;
    if (Array.isArray(v)) v.forEach((x) => add(`${k}[]`, x));
    else if (typeof v === "object") for (const [sk, sv] of Object.entries(v)) add(`${k}[${sk}]`, sv);
    else add(k, v);
  }
  return parts.length ? "?" + parts.join("&") : "";
}

async function plm(method, path, { query, body } = {}) {
  const url = BASE + normPath(path) + encodeQuery(query);
  const headers = { Accept: "application/json" };
  if (TOKEN) headers.Authorization = `Bearer ${TOKEN}`;
  if (body !== undefined) headers["Content-Type"] = "application/json";
  const res = await fetch(url, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await res.text();
  let data;
  try { data = text ? JSON.parse(text) : null; } catch { data = text; }
  if (!res.ok) {
    const hint = res.status === 401
      ? " — token ausente/inválido. Gere um token de integração no backoffice do PLM e configure PLM_TOKEN."
      : "";
    const err = new Error(`PLM ${method} ${normPath(path)} → HTTP ${res.status}${hint}\n${typeof data === "string" ? data : JSON.stringify(data)}`.slice(0, 4000));
    err.status = res.status;
    throw err;
  }
  return data;
}

async function getAll(path, query = {}, maxPages = 50) {
  const per_page = query.per_page || 100;
  let page = query.page || 1, all = [], count = null, pages = 0;
  while (pages < maxPages) {
    const r = await plm("GET", path, { query: { ...query, page, per_page } });
    if (!r || !Array.isArray(r.results)) return { data: r, partial: false };
    all.push(...r.results);
    count = r.count ?? count;
    pages++;
    if (r.results.length < per_page || (count != null && all.length >= count)) break;
    page++;
  }
  return { data: { count: count ?? all.length, results: all }, partial: count != null && all.length < count };
}

// ---------------------------------------------------------------- saída

function save(name, content) {
  mkdirSync(OUT_DIR, { recursive: true });
  const file = resolve(OUT_DIR, name);
  writeFileSync(file, content);
  return file;
}
const stamp = () => new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);

function deliver(data, label, saveAs) {
  const json = JSON.stringify(data, null, 1);
  if (saveAs || json.length > INLINE_LIMIT) {
    const file = save(saveAs || `${label}-${stamp()}.json`, json);
    const n = Array.isArray(data?.results) ? data.results.length : null;
    const preview = Array.isArray(data?.results) ? JSON.stringify(data.results.slice(0, 2), null, 1).slice(0, 6000) : json.slice(0, 6000);
    return `Resposta completa salva em: ${file}\n` +
      (n != null ? `Registros: ${n} (count informado pela API: ${data.count})\n` : "") +
      `Prévia:\n${preview}`;
  }
  return json;
}

// ---------------------------------------------------------------- relatório de peças

const nomeUser = (u) => (u ? [u.first_name, u.last_name].filter(Boolean).join(" ") || u.email || "" : "");
const uniq = (a) => [...new Set(a.filter(Boolean))];

function etapaAtual(stages = []) {
  const abertas = stages.filter((s) => !s.ends_at);
  const s = (abertas.length ? abertas : stages).slice(-1)[0];
  if (!s) return "";
  const nome = s.stage?.name ?? s.stage?.title ?? (typeof s.stage === "string" ? s.stage : "");
  return abertas.length > 1 ? abertas.map((x) => x.stage?.name ?? "").filter(Boolean).join(" | ") : nome;
}

function flatten(p) {
  const variants = p.variants || [];
  return {
    id: p.id,
    codigo: p.code ?? "",
    nome: p.name ?? "",
    tipo: p.type ?? "",
    marca: p.brand?.name ?? "",
    colecao: p.collection?.name ?? "",
    temporada: p.collection?.season ?? "",
    ano: p.collection?.year ?? "",
    status: p.completed_at ? "concluída" : p.deleted_at ? "cancelada" : "em andamento",
    etapa_atual: etapaAtual(p.stages),
    responsavel: nomeUser(p.responsible),
    modelista: nomeUser(p.modeler),
    fornecedor: p.supplier?.name ?? "",
    custo: p.cost ?? "",
    preco: p.price ?? "",
    preco_aprovado: p.pricing?.approved_price ?? "",
    markup: p.pricing?.markup ?? "",
    qtd_producao: p.production_quantity ?? "",
    n_variantes: variants.length,
    cores: uniq(variants.flatMap((v) => (v.colors || []).map((c) => c.name))).join(", "),
    tecidos: uniq((p.fabrics || []).map((f) => f.name)).join(", "),
    n_aviamentos: (p.trimmings || []).length,
    tags: (p.tags || []).flatMap((t) => (t.items || []).map((i) => `${t.name}: ${i.name}`)).join("; "),
    prazo: p.due_at ?? "",
    criada_em: p.inserted_at ?? "",
    concluida_em: p.completed_at ?? "",
    n_imagens: (p.images || []).length,
  };
}

const csvCell = (v) => {
  const s = String(v ?? "");
  return /[";\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
const toCSV = (rows) => {
  if (!rows.length) return "";
  const cols = Object.keys(rows[0]);
  return "﻿" + [cols.join(";"), ...rows.map((r) => cols.map((c) => csvCell(r[c])).join(";"))].join("\n");
};

function countBy(rows, key) {
  const m = {};
  for (const r of rows) { const k = r[key] || "(vazio)"; m[k] = (m[k] || 0) + 1; }
  return Object.entries(m).sort((a, b) => b[1] - a[1]);
}

// ---------------------------------------------------------------- busca na documentação

function deref(node, depth = 0, seen = new Set()) {
  if (depth > 6 || node == null || typeof node !== "object") return node;
  if (Array.isArray(node)) return node.map((n) => deref(n, depth + 1, seen));
  if (node.$ref) {
    const name = node.$ref.split("/").pop();
    if (seen.has(name)) return { $ref: name };
    return deref(spec().components.schemas[name], depth + 1, new Set([...seen, name]));
  }
  const out = {};
  for (const [k, v] of Object.entries(node)) if (k !== "example") out[k] = deref(v, depth + 1, seen);
  return out;
}

function buscarEndpoints(busca = "", detalhes = false) {
  const terms = busca.toLowerCase().split(/\s+/).filter(Boolean);
  const hits = [];
  for (const [path, ops] of Object.entries(spec().paths)) {
    for (const [method, op] of Object.entries(ops)) {
      if (!["get", "post", "put", "patch", "delete"].includes(method)) continue;
      const hay = `${method} ${path} ${op.summary || ""} ${op.description || ""}`.toLowerCase();
      if (terms.every((t) => hay.includes(t))) hits.push({ method: method.toUpperCase(), path: path.replace(/^\/open-api/, ""), op });
    }
  }
  const full = detalhes || hits.length <= 3;
  return hits.map(({ method, path, op }) => {
    const base = `${method} ${path} — ${op.summary || ""}`;
    if (!full) return base;
    const params = (op.parameters || []).map((p) => `  • ${p.name} (${p.in}${p.required ? ", obrigatório" : ""}): ${(p.description || "").slice(0, 160)}`).join("\n");
    const body = op.requestBody?.content?.["application/json"]?.schema;
    return [
      base,
      (op.description || "").slice(0, 1500),
      params && "Parâmetros:\n" + params,
      body && "Corpo (JSON schema):\n" + JSON.stringify(deref(body), null, 1).slice(0, 5000),
    ].filter(Boolean).join("\n");
  }).join(full ? "\n\n----------\n\n" : "\n") || "Nenhum endpoint encontrado. Tente outra palavra (em inglês: product, collection, stage, material, order, price...).";
}

// ---------------------------------------------------------------- ferramentas

const TOOLS = [
  {
    name: "plm_buscar_endpoints",
    description: "Procura na documentação oficial da API do PLM Coleção Moda quais endpoints existem e como usá-los (parâmetros e corpo). Use antes de consultar ou alterar algo que você não sabe o caminho. Palavras em inglês funcionam melhor (product, collection, stage, input-material, order, pricing, supplier, color, print, booking, custom field).",
    inputSchema: {
      type: "object",
      properties: {
        busca: { type: "string", description: "Palavras-chave; vazio lista todos os endpoints." },
        detalhes: { type: "boolean", description: "Mostrar parâmetros e corpo de cada endpoint encontrado." },
      },
    },
    annotations: { readOnlyHint: true },
  },
  {
    name: "plm_consultar",
    description: "Faz uma leitura (GET) na API do PLM. Ex.: caminho '/collections', '/products', '/products/123', '/stages', '/orders', '/input-materials', '/jobs/ID'. Filtros vão em 'parametros' (listas viram ids[]=1&ids[]=2). Respostas grandes são salvas em arquivo JSON e só uma prévia é devolvida. Em /products, use parametros.fields='id' quando só precisar dos IDs (muito mais rápido).",
    inputSchema: {
      type: "object",
      properties: {
        caminho: { type: "string", description: "Caminho a partir de /open-api, ex.: /products" },
        parametros: { type: "object", description: "Query string, ex.: {\"collections\":[12],\"status\":\"in_progress\"}" },
        todas_paginas: { type: "boolean", description: "Buscar todas as páginas e juntar os resultados." },
        max_paginas: { type: "integer", description: "Limite de páginas com todas_paginas (padrão 50 = 5.000 itens)." },
        salvar_como: { type: "string", description: "Nome do arquivo .json para salvar a resposta completa (em plm-exports/)." },
      },
      required: ["caminho"],
    },
    annotations: { readOnlyHint: true },
  },
  {
    name: "plm_relatorio_pecas",
    description: "Gera um relatório de peças (produtos) do PLM: busca todas as páginas com os filtros dados, achata cada peça numa linha (código, nome, coleção, marca, etapa atual, responsável, modelista, fornecedor, custo, preço, markup, cores, tecidos, prazos...) e salva um CSV (abre no Excel/Sheets). Devolve totais por coleção, etapa, status e fornecedor + caminho do CSV. Base ideal para relatórios e apresentações.",
    inputSchema: {
      type: "object",
      properties: {
        filtros: { type: "object", description: "Mesmos filtros de GET /products: collections, brands, stages, status (in_progress|completed|to_draw), codes, pl_suppliers, completed_after, completed_before, custom_field_values..." },
        nome_arquivo: { type: "string", description: "Nome do CSV (padrão: pecas-<data>.csv)." },
        max_paginas: { type: "integer", description: "Padrão 50 (5.000 peças)." },
      },
    },
    annotations: { readOnlyHint: true },
  },
  {
    name: "plm_alterar",
    description: "Faz uma ALTERAÇÃO no PLM (POST/PUT/DELETE) — muda dados reais do escritório. ANTES de chamar: confira o endpoint com plm_buscar_endpoints, mostre à usuária exatamente o que vai mudar (quais peças, campo antigo → novo) e só chame com confirmado=true depois que ela aprovar explicitamente. Operações '(async)' devolvem um job: acompanhe com plm_consultar caminho '/jobs/<id>'.",
    inputSchema: {
      type: "object",
      properties: {
        metodo: { type: "string", enum: ["POST", "PUT", "PATCH", "DELETE"] },
        caminho: { type: "string", description: "Ex.: /product/123, /product/123/stage/move, /products" },
        corpo: { type: ["object", "array"], description: "Corpo JSON da requisição." },
        parametros: { type: "object", description: "Query string, se houver." },
        confirmado: { type: "boolean", description: "true somente depois que a usuária aprovou esta alteração específica." },
      },
      required: ["metodo", "caminho", "confirmado"],
    },
    annotations: { readOnlyHint: false, destructiveHint: true },
  },
];

async function callTool(name, a = {}) {
  switch (name) {
    case "plm_buscar_endpoints":
      return buscarEndpoints(a.busca, a.detalhes);

    case "plm_consultar": {
      if (a.todas_paginas) {
        const { data, partial } = await getAll(a.caminho, a.parametros || {}, a.max_paginas || 50);
        const label = normPath(a.caminho).replace(/^\/open-api\//, "").replace(/\W+/g, "-");
        return (partial ? "ATENÇÃO: limite de páginas atingido, resultado parcial.\n" : "") + deliver(data, label, a.salvar_como);
      }
      const data = await plm("GET", a.caminho, { query: a.parametros });
      return deliver(data, normPath(a.caminho).replace(/^\/open-api\//, "").replace(/\W+/g, "-"), a.salvar_como);
    }

    case "plm_relatorio_pecas": {
      const { data, partial } = await getAll("/products", a.filtros || {}, a.max_paginas || 50);
      const rows = (data.results || []).map(flatten);
      const file = save(a.nome_arquivo || `pecas-${stamp()}.csv`, toCSV(rows));
      const raw = save(`pecas-${stamp()}-completo.json`, JSON.stringify(data.results || []));
      const sec = (t, k) => `${t}:\n` + countBy(rows, k).slice(0, 25).map(([n, c]) => `  ${n}: ${c}`).join("\n");
      const custo = rows.map((r) => Number(r.custo)).filter((n) => n > 0);
      const preco = rows.map((r) => Number(r.preco)).filter((n) => n > 0);
      const avg = (x) => (x.length ? (x.reduce((s, n) => s + n, 0) / x.length).toFixed(2) : "-");
      return [
        partial ? "ATENÇÃO: limite de páginas atingido, relatório parcial." : null,
        `Peças: ${rows.length} (count da API: ${data.count})`,
        `CSV: ${file}`,
        `JSON completo (variantes, consumos, imagens): ${raw}`,
        `Custo médio: ${avg(custo)} (${custo.length} com custo) · Preço médio: ${avg(preco)} (${preco.length} com preço)`,
        sec("Por coleção", "colecao"),
        sec("Por etapa atual", "etapa_atual"),
        sec("Por status", "status"),
        sec("Por fornecedor", "fornecedor"),
        sec("Por responsável", "responsavel"),
        "Prévia (5 linhas):\n" + JSON.stringify(rows.slice(0, 5), null, 1),
      ].filter(Boolean).join("\n\n");
    }

    case "plm_alterar": {
      if (a.confirmado !== true)
        return "Nada foi alterado. Mostre à usuária o que será mudado e chame de novo com confirmado=true só depois da aprovação dela.";
      const data = await plm(a.metodo, a.caminho, { query: a.parametros, body: a.corpo });
      return `Alteração enviada (${a.metodo} ${normPath(a.caminho)}).\n` + deliver(data, "alteracao");
    }
  }
  throw new Error(`Ferramenta desconhecida: ${name}`);
}

// ---------------------------------------------------------------- JSON-RPC / MCP stdio

const send = (msg) => process.stdout.write(JSON.stringify(msg) + "\n");

async function handle(msg) {
  const { id, method, params } = msg;
  if (id === undefined) return; // notificação
  try {
    let result;
    if (method === "initialize") {
      result = {
        protocolVersion: params?.protocolVersion || "2025-06-18",
        capabilities: { tools: {} },
        serverInfo: { name: "plm-colecao-moda", version: "0.1.0" },
        instructions: "Acesso à API do PLM Coleção Moda (peças, coleções, etapas, materiais, pedidos, preços). Leituras são livres; alterações só com aprovação explícita da usuária.",
      };
    } else if (method === "tools/list") {
      result = { tools: TOOLS };
    } else if (method === "tools/call") {
      try {
        const text = await callTool(params.name, params.arguments || {});
        result = { content: [{ type: "text", text: String(text) }] };
      } catch (e) {
        result = { content: [{ type: "text", text: e.message }], isError: true };
      }
    } else if (method === "ping") {
      result = {};
    } else {
      return send({ jsonrpc: "2.0", id, error: { code: -32601, message: `Método não suportado: ${method}` } });
    }
    send({ jsonrpc: "2.0", id, result });
  } catch (e) {
    send({ jsonrpc: "2.0", id, error: { code: -32603, message: e.message } });
  }
}

createInterface({ input: process.stdin }).on("line", (line) => {
  if (!line.trim()) return;
  let msg;
  try { msg = JSON.parse(line); } catch { return; }
  handle(msg);
});
