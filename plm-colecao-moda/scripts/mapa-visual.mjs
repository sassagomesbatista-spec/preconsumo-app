#!/usr/bin/env node
// Mapa visual de modelos do PLM: busca todas as peças, filtra por tipo (ex.: macaquinho),
// baixa as imagens (capa, croqui/3D, piloto, referência) e gera um HTML único, agrupado por cliente.
//
// Uso: node mapa-visual.mjs --tipo macaquinho --saida mapa-macaquinhos.html [--mock arquivo.json]
// Token: PLM_TOKEN (Bearer). Na nuvem do Claude Code: NODE_USE_ENV_PROXY=1 e PLM_TOKEN=proxy-injected.

import { writeFileSync, readFileSync } from "node:fs";

const args = Object.fromEntries(process.argv.slice(2).join(" ").split("--").filter(Boolean)
  .map((s) => { const [k, ...v] = s.trim().split(" "); return [k, v.join(" ") || true]; }));
const BASE = (process.env.PLM_BASE_URL || "https://plm.colecao.moda").replace(/\/$/, "");
const TOKEN = process.env.PLM_TOKEN || "";
const TIPO = String(args.tipo || "macaquinho");
const SAIDA = String(args.saida || `mapa-${TIPO}.html`);
const norm = (s) => String(s ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
// "macaquinho" também casa com "macacão curto", "macaquinho", "jumpsuit curto", "romper", "playsuit"
const PADROES = norm(TIPO).startsWith("macaqu")
  ? [/macaquinh/, /macacao curto/, /romper/, /playsuit/, /short jumpsuit/]
  : [new RegExp(norm(TIPO))];

const headers = () => ({ Accept: "application/json", ...(TOKEN ? { Authorization: `Bearer ${TOKEN}` } : {}) });
async function api(path, query = {}) {
  const qs = new URLSearchParams(Object.entries(query)).toString();
  const r = await fetch(`${BASE}/open-api${path}${qs ? "?" + qs : ""}`, { headers: headers() });
  if (!r.ok) throw new Error(`HTTP ${r.status} em ${path}: ${(await r.text()).slice(0, 300)}`);
  return r.json();
}
async function todas(path, query = {}) {
  let page = 1, out = [];
  for (;;) {
    const r = await api(path, { ...query, page, per_page: 100 });
    out.push(...r.results);
    process.stderr.write(`\r${path}: ${out.length}/${r.count}`);
    if (r.results.length < 100 || out.length >= r.count) break;
    page++;
  }
  process.stderr.write("\n");
  return out;
}

async function imagemDataUrl(produto, img) {
  const tentativas = [img.permalink, img.url];
  if (img.id && !args.mock) {
    try { const r = await api(`/products/${produto.id}/images/${img.id}`); tentativas.unshift(r.url || r.data?.url); } catch {}
  }
  for (const u of tentativas.filter(Boolean)) {
    try {
      const abs = u.startsWith("http") ? u : BASE + u;
      const r = await fetch(abs, { headers: abs.startsWith(BASE) ? headers() : {} });
      if (!r.ok) continue;
      const tipo = r.headers.get("content-type") || "image/jpeg";
      if (!tipo.startsWith("image/")) continue;
      return `data:${tipo};base64,${Buffer.from(await r.arrayBuffer()).toString("base64")}`;
    } catch {}
  }
  return null;
}

// Classifica a imagem pela anotação/tipo: piloto, 3D, croqui, capa, referência.
function rotulo(img) {
  const t = norm(`${img.type} ${img.notes}`);
  if (/pilot|prova|amostra|foto/.test(t)) return "Peça piloto";
  if (/3d|clo|render|digital/.test(t)) return "Desenho 3D";
  if (/sketch|croqui|desenho|tecnico/.test(t)) return "Croqui / desenho";
  if (/cover|capa/.test(t)) return "Capa";
  if (/refer/.test(t)) return "Referência";
  return img.type || "Imagem";
}
const ORDEM = ["Peça piloto", "Desenho 3D", "Capa", "Croqui / desenho", "Referência"];

const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const nome = (u) => (u ? [u.first_name, u.last_name].filter(Boolean).join(" ") || u.email : "");
const money = (n) => (n ? Number(n).toLocaleString("pt-BR", { style: "currency", currency: "BRL" }) : "—");
const data = (d) => (d ? new Date(d).toLocaleDateString("pt-BR") : "—");
const etapa = (p) => { const s = (p.stages || []).filter((x) => !x.ends_at).pop() || (p.stages || []).slice(-1)[0]; return s?.stage?.name || (p.completed_at ? "Concluída" : "—"); };
const cf = (p) => (p.custom_fields || []).filter((c) => c.value || c.row_value).map((c) => `${c.row_value || c.column_value || "Campo " + c.id}: ${c.value || ""}`);

function tecidos(p) {
  const m = new Map();
  for (const f of p.fabrics || []) m.set(f.material_id ?? f.id, { ...f, usos: new Set(), consumo: f.length, cores: new Set() });
  for (const v of p.variants || []) for (const f of v.fabrics || []) {
    const t = m.get(f.material_id) || { ...f, usos: new Set(), cores: new Set() };
    if (f.usage?.name) t.usos.add(f.usage.name);
    if (f.color?.name) t.cores.add(f.color.name);
    t.consumo ??= f.consumption;
    m.set(f.material_id, t);
  }
  return [...m.values()];
}

function card(p) {
  const imgs = [...p._imgs].sort((a, b) => ORDEM.indexOf(a.rotulo) - ORDEM.indexOf(b.rotulo));
  const principal = imgs.find((i) => i.src);
  const cores = (p.variants || []).flatMap((v) => v.colors || []);
  const tec = tecidos(p);
  const tem = (r) => imgs.some((i) => i.rotulo === r && i.src);
  return `<article class="card" data-busca="${esc(norm([p.code, p.name, p.collection?.name, p.brand?.name, ...tec.map((t) => t.name)].join(" ")))}">
  <div class="hero">${principal ? `<img src="${principal.src}" alt="${esc(p.name)}" loading="lazy">` : `<div class="sem">sem imagem</div>`}
    <div class="selos">${tem("Peça piloto") ? '<span class="selo ok">Piloto</span>' : '<span class="selo falta">sem piloto</span>'}${tem("Desenho 3D") ? '<span class="selo ok">3D</span>' : '<span class="selo falta">sem 3D</span>'}</div></div>
  ${imgs.length > 1 ? `<div class="thumbs">${imgs.filter((i) => i.src).map((i) => `<figure><img src="${i.src}" loading="lazy" onclick="zoom(this)"><figcaption>${esc(i.rotulo)}</figcaption></figure>`).join("")}</div>` : ""}
  <div class="info">
    <div class="cod">${esc(p.code || "s/ código")} · ${esc(p.collection?.name || "")} ${esc(p.collection?.year || "")}</div>
    <h3>${esc(p.name)}</h3>
    <div class="meta"><span>Etapa: <b>${esc(etapa(p))}</b></span><span>Modelista: <b>${esc(nome(p.modeler) || "—")}</b></span><span>Prazo: <b>${data(p.due_at)}</b></span></div>
    ${cores.length ? `<div class="cores">${cores.map((c) => `<span title="${esc(c.name)} ${esc(c.pantone || "")}"><i style="background:${esc(c.hex || "#ccc")}"></i>${esc(c.name)}</span>`).join("")}</div>` : ""}
    <h4>Tecidos</h4>
    ${tec.length ? `<table>${tec.map((t) => `<tr><td><b>${esc(t.name)}</b><br><small>${esc(t.code || "")}${t.supplier?.name ? " · " + esc(t.supplier.name) : ""}${t.usos.size ? " · " + esc([...t.usos].join(", ")) : ""}</small></td><td>${t.consumo ?? "—"} ${t.price_type === "meter" ? "m" : ""}<br><small>${t.width ? "larg. " + t.width + " m" : ""}${t.weight ? " · " + t.weight + " g" : ""}</small></td><td>${money(t.price)}</td></tr>`).join("")}</table>` : "<p class=muted>Nenhum tecido cadastrado</p>"}
    ${(p.trimmings || []).length ? `<h4>Aviamentos</h4><p class="small">${p.trimmings.map((t) => `${esc(t.name)} (${t.quantity ?? t.length ?? ""})`).join(" · ")}</p>` : ""}
    <div class="valores"><div>Custo<b>${money(p.cost)}</b></div><div>Preço<b>${money(p.price || p.pricing?.approved_price)}</b></div><div>Markup<b>${p.pricing?.markup ?? "—"}</b></div><div>Qtd. produção<b>${p.production_quantity ?? "—"}</b></div></div>
    ${cf(p).length ? `<details><summary>Ficha (campos do PLM)</summary><p class="small">${cf(p).map(esc).join("<br>")}</p></details>` : ""}
    ${p.description ? `<details><summary>Descrição</summary><p class="small">${esc(p.description)}</p></details>` : ""}
  </div></article>`;
}

function html(grupos, total, geradoEm) {
  const comPiloto = grupos.flatMap((g) => g.pecas).filter((p) => p._imgs.some((i) => i.rotulo === "Peça piloto" && i.src)).length;
  const com3d = grupos.flatMap((g) => g.pecas).filter((p) => p._imgs.some((i) => i.rotulo === "Desenho 3D" && i.src)).length;
  const tecTop = {};
  grupos.flatMap((g) => g.pecas).forEach((p) => tecidos(p).forEach((t) => (tecTop[t.name] = (tecTop[t.name] || 0) + 1)));
  const top = Object.entries(tecTop).sort((a, b) => b[1] - a[1]).slice(0, 8);
  return `<!DOCTYPE html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Mapa visual — ${esc(TIPO)}s</title><style>
:root{--ink:#1d1b1a;--muted:#7a736d;--line:#e7e1da;--bg:#faf7f3;--acc:#961163}
*{box-sizing:border-box}body{margin:0;font:14px/1.45 system-ui,-apple-system,"Segoe UI",sans-serif;color:var(--ink);background:var(--bg)}
header{padding:40px 32px 24px;max-width:1400px;margin:auto}h1{font-size:34px;margin:0 0 4px;letter-spacing:-.02em}.sub{color:var(--muted)}
.kpis{display:flex;gap:12px;flex-wrap:wrap;margin:20px 0}.kpi{background:#fff;border:1px solid var(--line);border-radius:12px;padding:12px 18px}.kpi b{display:block;font-size:24px}
.tags span{display:inline-block;background:#fff;border:1px solid var(--line);border-radius:99px;padding:3px 10px;margin:2px;font-size:12px}
.busca{width:100%;max-width:420px;padding:10px 14px;border:1px solid var(--line);border-radius:10px;font:inherit;margin-top:8px}
nav{position:sticky;top:0;background:var(--bg);border-bottom:1px solid var(--line);padding:10px 32px;z-index:2;overflow-x:auto;white-space:nowrap}nav a{margin-right:16px;color:var(--ink);text-decoration:none;font-weight:600}nav a small{color:var(--muted);font-weight:400}
section{max-width:1400px;margin:auto;padding:24px 32px}h2{font-size:22px;border-bottom:2px solid var(--ink);padding-bottom:6px}
.grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(300px,1fr));gap:18px}
.card{background:#fff;border:1px solid var(--line);border-radius:14px;overflow:hidden;display:flex;flex-direction:column}
.hero{position:relative;aspect-ratio:3/4;background:#f1ece6}.hero img{width:100%;height:100%;object-fit:contain}.sem{display:grid;place-items:center;height:100%;color:var(--muted)}
.selos{position:absolute;top:8px;left:8px;display:flex;gap:4px}.selo{font-size:11px;padding:2px 8px;border-radius:99px;font-weight:600}.ok{background:#1d1b1a;color:#fff}.falta{background:#fff;color:#b3261e;border:1px solid #f0c9c5}
.thumbs{display:flex;gap:6px;padding:8px;overflow-x:auto;border-bottom:1px solid var(--line)}.thumbs figure{margin:0;flex:0 0 72px}.thumbs img{width:72px;height:90px;object-fit:cover;border-radius:6px;cursor:zoom-in;background:#f1ece6}.thumbs figcaption{font-size:10px;color:var(--muted);text-align:center}
.info{padding:12px 14px 16px}.cod{font-size:12px;color:var(--muted)}h3{margin:2px 0 8px;font-size:17px}h4{margin:12px 0 4px;font-size:12px;text-transform:uppercase;letter-spacing:.06em;color:var(--muted)}
.meta{display:flex;flex-wrap:wrap;gap:4px 12px;font-size:12px}.cores{display:flex;flex-wrap:wrap;gap:6px;margin-top:8px;font-size:12px}.cores i{display:inline-block;width:12px;height:12px;border-radius:50%;border:1px solid #0002;margin-right:4px;vertical-align:-2px}
table{width:100%;border-collapse:collapse;font-size:12px}td{border-top:1px solid var(--line);padding:5px 4px;vertical-align:top}td small{color:var(--muted)}
.valores{display:grid;grid-template-columns:repeat(4,1fr);gap:6px;margin-top:12px;font-size:11px;color:var(--muted)}.valores b{display:block;color:var(--ink);font-size:13px}
.small{font-size:12px}.muted{color:var(--muted)}details{margin-top:8px;font-size:12px}summary{cursor:pointer;color:var(--acc)}
#z{position:fixed;inset:0;background:#000c;display:none;place-items:center;z-index:9}#z img{max-width:92vw;max-height:92vh}
@media print{nav,.busca{display:none}.card{break-inside:avoid}}
</style></head><body>
<header><div class="sub">Mapa visual · PLM Coleção Moda · gerado em ${esc(geradoEm)}</div><h1>Todos os ${esc(TIPO)}s desenvolvidos</h1>
<div class="kpis"><div class="kpi"><b>${total}</b>modelos</div><div class="kpi"><b>${grupos.length}</b>clientes</div><div class="kpi"><b>${comPiloto}</b>com foto da piloto</div><div class="kpi"><b>${com3d}</b>com desenho 3D</div></div>
${top.length ? `<div class="tags"><b class="small">Tecidos mais usados:</b> ${top.map(([n, c]) => `<span>${esc(n)} · ${c}</span>`).join("")}</div>` : ""}
<input class="busca" placeholder="Buscar por código, nome, tecido, cliente..." oninput="filtrar(this.value)"></header>
<nav>${grupos.map((g, i) => `<a href="#g${i}">${esc(g.cliente)} <small>${g.pecas.length}</small></a>`).join("")}</nav>
${grupos.map((g, i) => `<section id="g${i}"><h2>${esc(g.cliente)} <small class="muted">· ${g.pecas.length} modelo(s)</small></h2><div class="grid">${g.pecas.map(card).join("")}</div></section>`).join("")}
<div id="z" onclick="this.style.display='none'"><img></div>
<script>
function zoom(i){const z=document.getElementById('z');z.querySelector('img').src=i.src;z.style.display='grid'}
function filtrar(q){q=q.normalize('NFD').replace(/[\\u0300-\\u036f]/g,'').toLowerCase();document.querySelectorAll('.card').forEach(c=>c.style.display=c.dataset.busca.includes(q)?'':'none');document.querySelectorAll('section').forEach(s=>s.style.display=[...s.querySelectorAll('.card')].some(c=>c.style.display!=='none')?'':'none')}
</script></body></html>`;
}

// ------------------------------------------------------------------ principal
const produtos = args.mock
  ? JSON.parse(readFileSync(String(args.mock), "utf8"))
  : await todas("/products", { deleted: "false" });

const casa = (p) => PADROES.some((re) => re.test(norm(`${p.subtype} ${p.name} ${p.description} ${(p.tags || []).flatMap((t) => (t.items || []).map((i) => i.name)).join(" ")}`)));
const alvo = produtos.filter(casa);
process.stderr.write(`Peças no PLM: ${produtos.length} · ${TIPO}s encontrados: ${alvo.length}\n`);
if (!alvo.length) {
  const tipos = {};
  produtos.forEach((p) => (tipos[p.subtype || "(sem tipo)"] = (tipos[p.subtype || "(sem tipo)"] || 0) + 1));
  console.error("Nenhuma peça casou. Tipos existentes:", tipos);
}

for (const [i, p] of alvo.entries()) {
  process.stderr.write(`\rImagens: ${i + 1}/${alvo.length}`);
  p._imgs = [];
  for (const img of p.images || []) p._imgs.push({ rotulo: rotulo(img), src: await imagemDataUrl(p, img) });
}
process.stderr.write("\n");

const grupos = Object.values(alvo.reduce((acc, p) => {
  const c = p.brand?.name || "Sem cliente";
  (acc[c] ??= { cliente: c, pecas: [] }).pecas.push(p);
  return acc;
}, {})).sort((a, b) => b.pecas.length - a.pecas.length);
grupos.forEach((g) => g.pecas.sort((a, b) => String(b.inserted_at).localeCompare(String(a.inserted_at))));

writeFileSync(SAIDA, html(grupos, alvo.length, new Date().toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo" })));
console.log(`Mapa salvo em ${SAIDA} (${alvo.length} modelos, ${grupos.length} clientes)`);
