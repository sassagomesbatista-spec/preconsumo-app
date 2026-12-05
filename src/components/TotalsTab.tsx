import { useMemo, useState } from 'react'
import { Printer } from 'lucide-react'
import type { FabricRow } from '../types'

const C = {
  surface:  '#12141F',
  surface2: '#1A1D2E',
  border:   '#252A45',
  text:     '#E2E8F0',
  muted:    '#8892B0',
  purple:   '#7C6FCD',
  purpleLt: '#9D8FE0',
  purpleBg: '#1E1B35',
  teal:     '#4ECDC4',
  tealBg:   '#152828',
  pink:     '#E879A0',
  pinkBg:   '#1F1220',
  yellow:   '#F6C90E',
  yellowBg: '#1C1A0E',
}

interface ColorData { cor: string; consumo: number; pecas: number }
interface FabricEntry {
  tecido: string; consumoTotal: number; qtdPecas: number; qtdCores: number
  cores: string[]; colorBreakdown: ColorData[]
}

interface Props { rows: FabricRow[]; unidades?: Record<string, 'kg' | 'metro'>; clientName?: string; colecao?: string; selecao?: { exclCod: string[]; exclVar: string[] } }

// 'metro' -> 'm'; sem unidade cadastrada, assume kg (comportamento antigo)
const un = (u?: 'kg' | 'metro') => (u === 'metro' ? 'm' : 'kg')

const escHtml = (t: string) => String(t ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
const fmtQ = (n: number) => n.toLocaleString('pt-BR', { minimumFractionDigits: 3, maximumFractionDigits: 3 })

export default function TotalsTab({ rows, unidades = {}, clientName = '', colecao = '', selecao }: Props) {
  const [expanded, setExpanded] = useState<Set<string>>(new Set())

  const resumir = (rows: FabricRow[]): FabricEntry[] => {
    const map = new Map<string, { consumo: number; codes: Set<string>; colorMap: Map<string, { consumo: number; codes: Set<string> }> }>()
    for (const row of rows) {
      if (!map.has(row.tecido))
        map.set(row.tecido, { consumo: 0, codes: new Set(), colorMap: new Map() })
      const s = map.get(row.tecido)!
      s.consumo += row.consumoTotal
      s.codes.add(row.codigo)
      const cor = row.cor || '(sem cor)'
      const c = s.colorMap.get(cor) ?? { consumo: 0, codes: new Set<string>() }
      c.consumo += row.consumoTotal
      c.codes.add(row.codigo)
      s.colorMap.set(cor, c)
    }
    return [...map.entries()]
      .map(([tecido, s]) => {
        const breakdown = [...s.colorMap.entries()]
          .map(([cor, d]) => ({ cor, consumo: Math.round(d.consumo * 1000) / 1000, pecas: d.codes.size }))
          .sort((a, b) => b.consumo - a.consumo)
        return {
          tecido,
          consumoTotal: Math.round(s.consumo * 1000) / 1000,
          qtdPecas: s.codes.size,
          qtdCores: s.colorMap.size,
          cores: breakdown.map(b => b.cor),
          colorBreakdown: breakdown,
        }
      })
      .sort((a, b) => b.consumoTotal - a.consumoTotal)
  }
  const summary = useMemo(() => resumir(rows), [rows])  // eslint-disable-line react-hooks/exhaustive-deps

  // só os modelos/cores marcados em "Escolher modelos e cores" (Precificação)
  const rowsSel = useMemo(() => {
    const ec = new Set(selecao?.exclCod ?? []), ev = new Set(selecao?.exclVar ?? [])
    return rows.filter(r => !ec.has(r.codigo) && !ev.has(`${r.codigo}::${r.variante || '(sem variante)'}`))
  }, [rows, selecao])
  const filtrado = rowsSel.length !== rows.length


  // kg e metro não podem ser somados: um total por unidade
  const totalPorUnidade = (summary: FabricEntry[]) => {
    let kg = 0, m = 0
    summary.forEach(r => { if (unidades[r.tecido] === 'metro') m += r.consumoTotal; else kg += r.consumoTotal })
    const partes: string[] = []
    if (kg > 0 || m === 0) partes.push(`${kg.toFixed(3)} kg`)
    if (m > 0) partes.push(`${m.toFixed(3)} m`)
    return partes.join(' + ')
  }
  const consumoGeral = totalPorUnidade(summary)

  const totalPecas = useMemo(
    () => new Set(rows.map(r => r.codigo)).size,
    [rows]
  )

  // PDF para a cliente: só consumo de tecido (sem nenhum valor em R$)
  const imprimirConsumo = () => {
    if (rowsSel.length === 0) { alert('Nenhum modelo/cor selecionado em "Escolher modelos e cores" (aba Precificação).'); return }
    const w = window.open('', '_blank', 'width=1000,height=900')
    if (!w) return
    const rows = rowsSel
    const summary = resumir(rows)
    const consumoGeral = totalPorUnidade(summary)
    const col = colecao || rows[0]?.colecao || ''
    const hoje = new Date().toLocaleDateString('pt-BR')

    const geral = summary.map(s => {
      const u = un(unidades[s.tecido])
      return `
      <tr class="grp"><td colspan="2">${escHtml(s.tecido)}</td><td>${fmtQ(s.consumoTotal)} ${u}</td></tr>
      ${s.colorBreakdown.map(cb => `<tr><td></td><td class="left">${escHtml(cb.cor)}</td><td>${fmtQ(cb.consumo)} ${u}</td></tr>`).join('')}`
    }).join('')

    const porModelo = new Map<string, FabricRow[]>()
    rows.forEach(r => { const l = porModelo.get(r.codigo) ?? []; l.push(r); porModelo.set(r.codigo, l) })
    const modelos = [...porModelo.entries()].map(([cod, rs]) => {
      // peças do modelo: maior QTADE de cada variante (cada tecido repete a variante)
      const vm = new Map<string, number>()
      rs.forEach(r => vm.set(r.variante || '-', Math.max(vm.get(r.variante || '-') ?? 0, r.qtadeACortar || 0)))
      const pecas = [...vm.values()].reduce((a, b) => a + b, 0)
      return `
      <div class="modelo">
        <h3>REF ${escHtml(cod)} <span>${escHtml(rs[0].tipoPeca || '')} · ${pecas} peça(s)</span></h3>
        <table>
          <thead><tr><th class="left">Variante</th><th class="left">Tecido</th><th class="left">Cor do tecido</th><th>Peças</th><th>Consumo/peça</th><th>Consumo total</th></tr></thead>
          <tbody>${rs.map(r => {
            const u = un(unidades[r.tecido])
            return `<tr><td class="left">${escHtml(r.variante)}</td><td class="left">${escHtml(r.tecido)}</td><td class="left">${escHtml(r.cor || '-')}</td><td>${r.qtadeACortar || 0}</td><td>${fmtQ(r.consumo || 0)} ${u}</td><td><b>${fmtQ(r.consumoTotal || 0)} ${u}</b></td></tr>`
          }).join('')}</tbody>
        </table>
      </div>`
    }).join('')

    w.document.write(`<!DOCTYPE html><html><head><meta charset="utf-8">
<title>Consumo de Tecido — ${escHtml(clientName)} ${escHtml(col)}</title>
<style>
  *{margin:0;padding:0;box-sizing:border-box}
  body{font-family:Arial,sans-serif;color:#1a1a1a;padding:32px;font-size:11px}
  h1{font-size:18px;margin-bottom:4px}
  h2{font-size:13px;margin:22px 0 8px;text-transform:uppercase;letter-spacing:.5px}
  h3{font-size:12px;margin:16px 0 6px}
  h3 span{font-weight:400;color:#666}
  p.sub{color:#666;font-size:11px;margin-bottom:8px}
  table{width:100%;border-collapse:collapse}
  th,td{border:1px solid #ddd;padding:5px 8px;text-align:right}
  th{background:#1a1a1a;color:#fff;font-size:10px;text-transform:uppercase;letter-spacing:.5px}
  .left{text-align:left}
  tr.grp td{background:#eee;font-weight:700;text-align:left}
  tr.grp td:last-child{text-align:right}
  .modelo{page-break-inside:avoid}
  .total{margin-top:8px;font-weight:700}
  .footer{margin-top:24px;font-size:10px;color:#999;text-align:center}
  @media print{body{padding:16px}}
</style></head><body>
<h1>Consumo de Tecido</h1>
<p class="sub">${clientName ? `Cliente: <b>${escHtml(clientName)}</b> &nbsp;·&nbsp; ` : ''}${col ? `Coleção: <b>${escHtml(col)}</b> &nbsp;·&nbsp; ` : ''}${porModelo.size} modelo(s) &nbsp;·&nbsp; ${hoje}</p>
<p class="total">Consumo total: ${escHtml(consumoGeral)}</p>

<h2>Total por tecido e cor</h2>
<table>
  <thead><tr><th class="left">Tecido</th><th class="left">Cor</th><th>Consumo total</th></tr></thead>
  <tbody>${geral}</tbody>
</table>

<h2>Por modelo</h2>
${modelos}

<div class="footer">Samanta Gomes Fashion Office &nbsp;·&nbsp; Gerado em ${hoje}</div>
<script>setTimeout(()=>window.print(),300)</script>
</body></html>`)
    w.document.close()
  }

  const toggle = (tecido: string) =>
    setExpanded(prev => {
      const next = new Set(prev)
      next.has(tecido) ? next.delete(tecido) : next.add(tecido)
      return next
    })

  return (
    <div className="flex flex-col gap-5">
      <div className="flex justify-end">
        <button onClick={imprimirConsumo}
          className="flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-medium"
          style={{ background: C.tealBg, color: C.teal, border: `1px solid ${C.teal}` }}>
          <Printer size={13} /> PDF de consumo de tecido
        </button>
      </div>
      {filtrado && (
        <p className="text-xs text-right -mt-3" style={{ color: C.muted }}>
          O PDF sai só com os modelos/cores marcados em "Escolher modelos e cores" (aba Precificação).
        </p>
      )}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        <StatCard label="Consumo Total Geral" value={consumoGeral}
          bg={C.tealBg} border={C.teal} text={C.teal} />
        <StatCard label="Total de Peças" value={String(totalPecas)}
          bg={C.purpleBg} border={C.purple} text={C.purpleLt} />
        <StatCard label="Total de Tecidos" value={String(summary.length)}
          bg={C.pinkBg} border={C.pink} text={C.pink} />
        <StatCard label="Total de Variantes" value={String(new Set(rows.map(r => r.variante)).size)}
          bg={C.yellowBg} border={C.yellow} text={C.yellow} />
      </div>

      <div className="rounded-xl overflow-auto shadow-sm"
        style={{ border: `1px solid ${C.border}`, maxHeight: 'calc(100vh - 420px)' }}>
        <table className="w-full text-sm border-collapse">
          <thead style={{ position: 'sticky', top: 0 }}>
            <tr>
              {['','Tecido','Consumo Total','Qtd. Peças','Qtd. Cores','Cores'].map((h, i) => (
                <th key={i} className="px-4 py-3 text-left font-semibold text-xs"
                  style={{ background: C.surface2, borderBottom: `1px solid ${C.border}`, color: C.muted }}>
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {summary.map((s, i) => {
              const isOpen = expanded.has(s.tecido)
              return (
                <>
                  <tr key={s.tecido}
                    style={{ background: i % 2 === 0 ? C.surface : '#161829', borderBottom: isOpen ? 'none' : `1px solid ${C.border}` }}
                    className="hover:bg-[#1E2138] transition-colors cursor-pointer"
                    onClick={() => toggle(s.tecido)}>
                    <td className="px-3 py-2.5 w-8 text-center" style={{ color: C.muted, fontSize: 10 }}>
                      {isOpen ? '▼' : '▶'}
                    </td>
                    <td className="px-4 py-2.5 font-medium" style={{ color: C.text }}>{s.tecido}</td>
                    <td className="px-4 py-2.5 text-right">
                      <span className="font-bold text-base" style={{ color: C.teal }}>{s.consumoTotal.toFixed(3)}</span>
                      <span className="text-xs ml-1" style={{ color: C.muted }}>{un(unidades[s.tecido])}</span>
                    </td>
                    <td className="px-4 py-2.5 text-right font-semibold" style={{ color: C.purpleLt }}>{s.qtdPecas}</td>
                    <td className="px-4 py-2.5 text-right font-semibold" style={{ color: C.pink }}>{s.qtdCores}</td>
                    <td className="px-4 py-2.5">
                      <div className="flex flex-wrap gap-1">
                        {s.cores.map(c => (
                          <span key={c} className="text-xs px-2 py-0.5 rounded-full"
                            style={{ background: C.surface2, color: C.muted, border: `1px solid ${C.border}` }}>
                            {c}
                          </span>
                        ))}
                      </div>
                    </td>
                  </tr>

                  {isOpen && (
                    <tr key={`${s.tecido}-breakdown`}
                      style={{ background: '#111520', borderBottom: `1px solid ${C.border}` }}>
                      <td />
                      <td colSpan={5} className="px-4 py-3">
                        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 gap-2">
                          {s.colorBreakdown.map(cb => (
                            <div key={cb.cor} className="rounded-lg px-3 py-2 text-xs"
                              style={{ background: C.surface2, border: `1px solid ${C.border}` }}>
                              <p className="font-medium truncate" style={{ color: C.text }}>{cb.cor}</p>
                              <p className="font-bold mt-0.5" style={{ color: C.teal }}>{cb.consumo.toFixed(3)} {un(unidades[s.tecido])}</p>
                              <p style={{ color: C.muted }}>{cb.pecas} peças</p>
                            </div>
                          ))}
                        </div>
                      </td>
                    </tr>
                  )}
                </>
              )
            })}
          </tbody>
        </table>
      </div>
    </div>
  )
}

function StatCard({ label, value, unit, bg, border, text }: {
  label: string; value: string; unit?: string; bg: string; border: string; text: string
}) {
  return (
    <div className="rounded-xl p-4" style={{ background: bg, border: `1px solid ${border}` }}>
      <p className="text-xs font-medium uppercase tracking-wide mb-1" style={{ color: text, opacity: 0.7 }}>{label}</p>
      <p className="text-2xl font-bold" style={{ color: text }}>
        {value}
        {unit && <span className="text-sm font-normal ml-1" style={{ opacity: 0.6 }}>{unit}</span>}
      </p>
    </div>
  )
}
