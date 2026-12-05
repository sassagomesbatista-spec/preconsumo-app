// Layout dos PDFs que vão para a cliente (consumo de tecido e matéria-prima).
// Mesma identidade da Proposta Comercial: logo, dados da empresa, quadro da
// cliente, cards de resumo e tabelas por seção.

export const esc = (t: unknown) =>
  String(t ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

export const brl = (n: number) => n.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })
// preço unitário: mostra até 4 casas quando o preço tem centavos quebrados
// (ex. R$ 0,1218), senão 60 × "R$ 0,12" não fecha com o total
export const brlUnit = (n: number) => n.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL', minimumFractionDigits: 2, maximumFractionDigits: 4 })

// quantidade: até 3 casas, sem zeros sobrando (29,7 m · 120 un · 0,087 kg)
export const qtd = (n: number) => n.toLocaleString('pt-BR', { minimumFractionDigits: 0, maximumFractionDigits: 3 })

export interface DocCliente {
  titulo: string
  subtitulo?: string
  cliente?: string
  colecao?: string
  cards: { label: string; valor: string; destaque?: boolean }[]
  corpo: string
}

const CSS = `
  *{margin:0;padding:0;box-sizing:border-box}
  html{-webkit-print-color-adjust:exact;print-color-adjust:exact}
  @page{size:A4;margin:14mm 12mm}
  body{font-family:Arial,Helvetica,sans-serif;color:#1f1f1f;font-size:10.5px;line-height:1.35}
  .top{display:flex;justify-content:space-between;align-items:center;border-bottom:2px solid #1f1f1f;padding-bottom:12px}
  .top img{height:50px}
  .empresa{text-align:right;font-size:9px;color:#555;line-height:1.55}
  .empresa b{color:#1f1f1f;font-size:10px}
  .titulo{display:flex;justify-content:space-between;align-items:flex-end;margin:20px 0 12px}
  h1{font-size:19px;letter-spacing:1.5px;text-transform:uppercase;font-weight:700}
  .titulo .sub{font-size:10px;color:#777;margin-top:3px;letter-spacing:.3px}
  .data{font-size:10px;color:#555;text-align:right}
  .cli{display:grid;grid-template-columns:1fr 1fr;gap:6px 24px;background:#f5f3f0;padding:11px 16px;border-radius:4px}
  .cli span{display:block;font-size:8.5px;color:#888;text-transform:uppercase;letter-spacing:.6px}
  .cli b{font-size:12px}
  .cards{display:flex;gap:10px;margin:14px 0 6px}
  .card{flex:1;border:1px solid #e2ded8;border-radius:4px;padding:9px 12px}
  .card span{display:block;font-size:8.5px;color:#888;text-transform:uppercase;letter-spacing:.6px;margin-bottom:3px}
  .card b{font-size:15px}
  .card.destaque{flex:1.5;background:#1f1f1f;border-color:#1f1f1f;color:#fff}
  .card.destaque span{color:#bbb}
  h2{font-size:11px;text-transform:uppercase;letter-spacing:1.2px;margin:22px 0 8px;padding-bottom:5px;border-bottom:1px solid #1f1f1f;display:flex;justify-content:space-between;align-items:baseline}
  h2 small{font-size:9px;color:#888;letter-spacing:.3px;text-transform:none;font-weight:400}
  table{width:100%;border-collapse:collapse}
  th{background:#1f1f1f;color:#fff;font-size:8.5px;text-transform:uppercase;letter-spacing:.6px;padding:7px 8px;text-align:right;font-weight:700}
  td{padding:6px 8px;border-bottom:1px solid #ebe8e4;text-align:right;vertical-align:top}
  th.l,td.l{text-align:left}
  tbody tr:nth-child(even) td{background:#faf9f7}
  tr.grupo td{background:#f5f3f0!important;font-weight:700;font-size:9px;text-transform:uppercase;letter-spacing:.6px;color:#555;padding:5px 8px}
  tr.sub td{font-weight:700;background:#fff!important;border-bottom:1px solid #cfcac3}
  tfoot{display:table-row-group}
  tfoot td{font-weight:700;font-size:11.5px;border-top:2px solid #1f1f1f;border-bottom:none;background:#fff}
  .b{font-weight:700}
  .muted{color:#888}
  .cor{display:inline-block;border:1px solid #d8d3cc;border-radius:10px;padding:1px 8px;margin:2px 4px 0 0;font-size:9px;background:#fff}
  .resumo{margin-top:14px;margin-left:auto;width:55%;border:1px solid #1f1f1f;border-radius:4px;overflow:hidden}
  .resumo div{display:flex;justify-content:space-between;padding:7px 12px;border-bottom:1px solid #ebe8e4}
  .resumo div.total{background:#1f1f1f;color:#fff;font-weight:700;font-size:13px;border:none}
  .nota{margin-top:8px;font-size:9px;color:#777;font-style:italic;text-align:right}
  .modelo{margin-top:16px;border:1px solid #e2ded8;border-radius:4px;page-break-inside:avoid;break-inside:avoid}
  .modelo .cab{display:flex;justify-content:space-between;align-items:center;background:#f5f3f0;padding:9px 12px;border-bottom:1px solid #e2ded8}
  .modelo .cab b{font-size:12px}
  .modelo .cab .ref{font-size:9px;color:#888;letter-spacing:.6px;text-transform:uppercase}
  .modelo .pecas{text-align:right;font-size:10px;color:#555}
  .modelo .pecas b{font-size:14px;color:#1f1f1f}
  .modelo .corpo{padding:10px 12px 12px}
  .modelo .rot{font-size:8.5px;text-transform:uppercase;letter-spacing:.8px;color:#888;margin:10px 0 5px;font-weight:700}
  .modelo .rot:first-child{margin-top:0}
  .quebra{page-break-before:always;break-before:page}
  .footer{margin-top:26px;padding-top:8px;border-top:1px solid #e2ded8;font-size:8.5px;color:#999;display:flex;justify-content:space-between}
`

export function docCliente(d: DocCliente): string {
  const logo = `${window.location.origin}/logo.png`
  const hoje = new Date().toLocaleDateString('pt-BR')
  return `<!DOCTYPE html><html><head><meta charset="utf-8">
<title>${esc(d.titulo)} — ${esc(d.cliente || '')} ${esc(d.colecao || '')}</title>
<style>${CSS}</style></head><body>
<div class="top">
  <img src="${logo}" alt="Samanta Gomes" onerror="this.style.display='none'">
  <div class="empresa">
    <b>Samanta Gomes Fashion Office Ltda</b><br>
    CNPJ 45.966.999/0001-66<br>
    Av. Julio Antonio Thurler, 227, sala 301 — Olaria, Nova Friburgo/RJ<br>
    samantafashionoffice.com.br &nbsp;·&nbsp; @samantagomesoffice
  </div>
</div>
<div class="titulo">
  <div><h1>${esc(d.titulo)}</h1>${d.subtitulo ? `<div class="sub">${esc(d.subtitulo)}</div>` : ''}</div>
  <div class="data">Emitido em <b>${hoje}</b></div>
</div>
<div class="cli">
  <div><span>Cliente</span><b>${esc(d.cliente || '—')}</b></div>
  <div><span>Coleção</span><b>${esc(d.colecao || '—')}</b></div>
</div>
<div class="cards">
  ${d.cards.map(c => `<div class="card${c.destaque ? ' destaque' : ''}"><span>${esc(c.label)}</span><b>${c.valor}</b></div>`).join('')}
</div>
${d.corpo}
<div class="footer"><span>Samanta Gomes Fashion Office</span><span>Documento gerado em ${hoje}</span></div>
<script>window.onload=()=>setTimeout(()=>window.print(),400)</script>
</body></html>`
}

export function abrirDoc(html: string) {
  const w = window.open('', '_blank', 'width=1000,height=900')
  if (!w) { alert('O navegador bloqueou a janela do PDF. Libere pop-ups para este site e tente de novo.'); return }
  w.document.write(html)
  w.document.close()
}
