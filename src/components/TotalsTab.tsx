import { useMemo, useState } from 'react'
import { Printer } from 'lucide-react'
import { docCliente, abrirDoc, esc, qtd } from '../utils/pdfCliente'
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
    const rows = rowsSel
    const col = colecao || rows[0]?.colecao || ''
    const u = (t: string) => un(unidades[t])
    const chaveVar = (r: FabricRow) => r.variante || '(sem variante)'

    // modelos → variantes (cor da peça) → linhas de tecido
    const porModelo = new Map<string, FabricRow[]>()
    rows.forEach(r => { const l = porModelo.get(r.codigo) ?? []; l.push(r); porModelo.set(r.codigo, l) })
    const pecasModelo = (rs: FabricRow[]) => {
      const vm = new Map<string, number>()
      rs.forEach(r => vm.set(chaveVar(r), Math.max(vm.get(chaveVar(r)) ?? 0, r.qtadeACortar || 0)))
      return vm
    }
    let totalPecas = 0
    const coresPeca = new Set<string>()
    porModelo.forEach(rs => pecasModelo(rs).forEach((q, v) => { totalPecas += q; coresPeca.add(v.trim().toLowerCase()) }))

    // tecido + cor do tecido: peças e consumo
    type Tc = { tecido: string; cor: string; pecas: number; qt: number }
    const tcMap = new Map<string, Tc>()
    rows.forEach(r => {
      const cor = r.cor || '(sem cor)', k = `${r.tecido}|${cor}`
      const e = tcMap.get(k) ?? { tecido: r.tecido, cor, pecas: 0, qt: 0 }
      e.pecas += r.qtadeACortar || 0; e.qt += r.consumoTotal || 0; tcMap.set(k, e)
    })
    const tcs = [...tcMap.values()].sort((a, b) => a.tecido.localeCompare(b.tecido) || a.cor.localeCompare(b.cor))
    const linhasTec = [...new Set(tcs.map(t => t.tecido))].map(nome => {
      const ls = tcs.filter(t => t.tecido === nome)
      const html = ls.map(t => `<tr><td class="l">${esc(t.tecido)}</td><td class="l">${esc(t.cor)}</td><td>${t.pecas}</td><td class="b">${qtd(t.qt)} ${u(t.tecido)}</td></tr>`).join('')
      return ls.length < 2 ? html
        : html + `<tr class="sub"><td class="l" colspan="2">Total ${esc(nome)}</td><td></td><td>${qtd(ls.reduce((s, t) => s + t.qt, 0))} ${u(nome)}</td></tr>`
    }).join('')

    const fichas = [...porModelo.entries()].map(([cod, rs]) => {
      const vm = pecasModelo(rs)
      const pecas = [...vm.values()].reduce((a, b) => a + b, 0)
      const tecidos = [...new Set(rs.map(r => r.tecido))]
      const linhas = [...vm.keys()].map(v => {
        const rv = rs.filter(r => chaveVar(r) === v)
        return rv.map((r, i) => `<tr>
          ${i === 0 ? `<td class="l b" rowspan="${rv.length}">${esc(v)}</td><td rowspan="${rv.length}">${vm.get(v)}</td>` : ''}
          <td class="l">${esc(r.tecido)}</td><td class="l">${esc(r.cor || '-')}</td>
          <td>${qtd(r.consumo || 0)} ${u(r.tecido)}</td><td class="b">${qtd(r.consumoTotal || 0)} ${u(r.tecido)}</td></tr>`).join('')
      }).join('')
      const totTec = tecidos.map(t => `${esc(t)}: ${qtd(rs.filter(r => r.tecido === t).reduce((s, r) => s + (r.consumoTotal || 0), 0))} ${u(t)}`).join(' &nbsp;·&nbsp; ')
      return `<div class="modelo">
        <div class="cab"><div><div class="ref">Ref. ${esc(cod)}</div><b>${esc(rs[0].tipoPeca || '')}</b></div>
          <div class="pecas"><b>${pecas}</b> peças<br>${[...vm.entries()].map(([v, q]) => `<span class="cor">${esc(v)} · ${q}</span>`).join('')}</div></div>
        <div class="corpo">
          <table>
            <thead><tr><th class="l">Cor da peça</th><th>Peças</th><th class="l">Tecido</th><th class="l">Cor do tecido</th><th>Consumo/peça</th><th>Consumo total</th></tr></thead>
            <tbody>${linhas}</tbody>
            <tfoot><tr><td class="l" colspan="6" style="text-align:left">Total do modelo — ${totTec}</td></tr></tfoot>
          </table>
        </div></div>`
    }).join('')

    const corpo = `
<h2>Consumo por tecido e cor <small>quantidade total para o pedido</small></h2>
<table>
  <thead><tr><th class="l">Tecido</th><th class="l">Cor do tecido</th><th>Peças</th><th>Consumo total</th></tr></thead>
  <tbody>${linhasTec}</tbody>
</table>

<h2>Detalhamento por modelo</h2>
${fichas}`

    abrirDoc(docCliente({
      titulo: 'Consumo de Tecido', subtitulo: 'Quantidade de tecido por modelo e cor',
      cliente: clientName, colecao: col,
      cards: [
        { label: 'Modelos', valor: String(porModelo.size) },
        { label: 'Cores', valor: String(coresPeca.size) },
        { label: 'Peças', valor: String(totalPecas) },
        { label: 'Consumo total', valor: (() => {
          let kg = 0, m = 0
          rows.forEach(r => { if (unidades[r.tecido] === 'metro') m += r.consumoTotal || 0; else kg += r.consumoTotal || 0 })
          return [kg > 0 || m === 0 ? `${qtd(kg)} kg` : '', m > 0 ? `${qtd(m)} m` : ''].filter(Boolean).join(' + ')
        })(), destaque: true },
      ],
      corpo,
    }))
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
