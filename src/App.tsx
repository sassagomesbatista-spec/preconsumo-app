import { useState, useCallback, useEffect, useRef, useMemo } from 'react'
import { Download, RefreshCw, FileUp, Table2, BarChart3, Sigma, Tag, ShoppingCart, AlertCircle, CheckCircle2, History, LogOut, Link2 } from 'lucide-react'
import UploadZone from './components/UploadZone'
import DataTable from './components/DataTable'
import AnalysisTab from './components/AnalysisTab'
import TotalsTab from './components/TotalsTab'
import PricingTab from './components/PricingTab'
import type { Selecao } from './components/PricingTab'
import type { AtacadoPreco } from './components/PricingTab'
import ResaleTab from './components/ResaleTab'
import HistoryTab from './components/HistoryTab'
import { importExcel } from './utils/excelImport'
import { exportExcel } from './utils/excelExport'
import { trpc } from './lib/trpc'
import type { FabricRow, ImportResult } from './types'

type Tab = 'dados' | 'analise' | 'totais' | 'precificacao' | 'revenda' | 'historico'

const C = {
  bg:       '#0A0C14',
  surface:  '#12141F',
  surface2: '#1A1D2E',
  border:   '#252A45',
  text:     '#E2E8F0',
  muted:    '#8892B0',
  purple:   '#7C6FCD',
  purpleBg: '#1E1B35',
  teal:     '#4ECDC4',
  pink:     '#E879A0',
  yellow:   '#F6C90E',
}

const STORAGE_KEY = 'preconsumo-state-v1'

interface PersistedState {
  result: ImportResult
  clientName: string
  colecao: string
  tab: Tab
  currentProjectId?: number | null
  erpQuoteNumber?: string | null
  pricingConfig?: unknown
  revendaConfig?: unknown
  atacadoPrecos?: AtacadoPreco[]
  selecao?: Selecao
}

function loadPersisted(): PersistedState | null {
  try {
    const s = localStorage.getItem(STORAGE_KEY)
    if (!s) return null
    return JSON.parse(s) as PersistedState
  } catch { return null }
}

// pricingJson guarda { pricing, revenda, precos } desde que a Ordem de Produção
// do ERP passou a puxar o preço unitário calculado aqui — "precos" é só o
// resultado já calculado (AtacadoPreco[]), não outra config, pra o ERP não
// precisar reimplementar a fórmula de precificação (base, tecido, outros
// custos, nº de operações, ajuste manual por código...) do zero.
// Projetos salvos antes disso têm o objeto de precificação "cru" nesse campo
// (sem essas chaves) — trata como pricing legado, sem revenda/precos.
function splitPricingJson(raw: string | null | undefined): { pricing: unknown; revenda: unknown; precos: AtacadoPreco[] } {
  if (!raw) return { pricing: null, revenda: null, precos: [] }
  try {
    const parsed = JSON.parse(raw)
    if (parsed && typeof parsed === 'object' && ('pricing' in parsed || 'revenda' in parsed || 'precos' in parsed)) {
      return { pricing: parsed.pricing ?? null, revenda: parsed.revenda ?? null, precos: parsed.precos ?? [] }
    }
    return { pricing: parsed, revenda: null, precos: [] }
  } catch { return { pricing: null, revenda: null, precos: [] } }
}

export default function App() {
  const persisted = loadPersisted()
  const [result, setResult] = useState<ImportResult | null>(persisted?.result ?? null)
  const [rows, setRows] = useState<FabricRow[]>(persisted?.result?.rows ?? [])
  const [tab, setTab] = useState<Tab>(persisted?.tab ?? 'dados')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [updateMsg, setUpdateMsg] = useState<string | null>(null)
  const updateModelsInputRef = useRef<HTMLInputElement>(null)
  const [exporting, setExporting] = useState(false)
  const [clientName, setClientName] = useState(persisted?.clientName ?? '')
  const [colecao, setColecao] = useState(persisted?.colecao ?? '')
  const [currentProjectId, setCurrentProjectId] = useState<number | null>(persisted?.currentProjectId ?? null)
  const [erpQuoteNumber, setErpQuoteNumber] = useState<string | null>(persisted?.erpQuoteNumber ?? null)
  const [pricingConfig, setPricingConfig] = useState<unknown>(persisted?.pricingConfig ?? null)
  const [revendaConfig, setRevendaConfig] = useState<unknown>(persisted?.revendaConfig ?? null)
  const [atacadoPrecos, setAtacadoPrecos] = useState<AtacadoPreco[]>(persisted?.atacadoPrecos ?? [])
  const [pricingKey, setPricingKey] = useState(0)
  // modelos/cores escolhidos em "Escolher modelos e cores" (vale pra Precificação e Totalizações)
  const [selecao, setSelecao] = useState<Selecao>(persisted?.selecao ?? { exclCod: [], exclVar: [] })

  const me = trpc.auth.me.useQuery()
  const isAdmin = me.data?.role === 'admin'
  const logout = trpc.auth.logout.useMutation({ onSuccess: () => window.location.reload() })
  const saveProject = trpc.projects.save.useMutation({ onSuccess: ({ id }) => setCurrentProjectId(id) })
  const utils = trpc.useUtils()
  const loadProject = utils.projects.get

  const handleOpenHistoryProject = useCallback(async (id: number) => {
    setLoading(true)
    try {
      const p = await loadProject.fetch({ id })
      const data = JSON.parse(p.dataJson) as ImportResult
      const { pricing, revenda, precos } = splitPricingJson(p.pricingJson)
      setResult(data)
      setRows(data.rows)
      setClientName(p.clientName)
      setColecao(p.colecao)
      setCurrentProjectId(p.id)
      setErpQuoteNumber((p as any).erpQuoteNumber ?? null)
      setPricingConfig(pricing)
      setRevendaConfig(revenda)
      setAtacadoPrecos(precos)
      setPricingKey(k => k + 1); setSelecao({ exclCod: [], exclVar: [] })
      setTab('dados')
    } catch {
      setError('Não foi possível carregar este projeto.')
    } finally {
      setLoading(false)
    }
  }, [loadProject])

  // Link direto do ERP ("Ver projeto no Préconsumo") — ?project=123 na URL abre
  // esse projeto sozinho, sem precisar procurar no Histórico.
  useEffect(() => {
    const params = new URLSearchParams(window.location.search)
    const projectId = params.get('project')
    if (projectId) handleOpenHistoryProject(Number(projectId))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

useEffect(() => {
    if (!result) { localStorage.removeItem(STORAGE_KEY); return }
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify({
        result: { ...result, rows }, clientName, colecao, tab, currentProjectId, erpQuoteNumber, pricingConfig, revendaConfig, atacadoPrecos, selecao,
      }))
    } catch { /* quota excedida, ignora */ }
  }, [result, rows, clientName, colecao, tab, currentProjectId, erpQuoteNumber, pricingConfig, revendaConfig, atacadoPrecos, selecao])

  // Autosave na nuvem (histórico compartilhado) — debounced
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const savingRef = useRef(false)
  useEffect(() => {
    if (!result) return
    if (saveTimer.current) clearTimeout(saveTimer.current)
    const attempt = () => {
      // Se já tem um salvamento em andamento (ex: o da importação ainda não
      // voltou do servidor), NÃO descarta esse salvamento — só espera um
      // pouco e tenta de novo, senão mudanças que caem nessa janela (como o
      // preço calculado na aba Precificação) somem sem nunca serem salvas.
      if (savingRef.current) { saveTimer.current = setTimeout(attempt, 300); return }
      savingRef.current = true
      saveProject.mutate({
        id: currentProjectId ?? undefined,
        clientName, colecao,
        dataJson: JSON.stringify({ ...result, rows, clientName, colecao }),
        pricingJson: (pricingConfig || revendaConfig || atacadoPrecos.length > 0)
          ? JSON.stringify({ pricing: pricingConfig, revenda: revendaConfig, precos: atacadoPrecos })
          : undefined,
      }, { onSettled: () => { savingRef.current = false } })
    }
    saveTimer.current = setTimeout(attempt, 1500)
    return () => { if (saveTimer.current) clearTimeout(saveTimer.current) }
    // saveProject (objeto da mutation) muda de identidade a cada chamada —
    // inclui-lo aqui faz o efeito reagendar o salvamento sem parar.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [result, rows, clientName, colecao, pricingConfig, revendaConfig, atacadoPrecos, currentProjectId])

  const handleFile = useCallback(async (file: File) => {
    setLoading(true); setError(null)
    try {
      const imported = await importExcel(file)
      setResult(imported); setRows(imported.rows)
      setClientName(imported.clientName); setColecao(imported.colecao)
      setCurrentProjectId(null); setPricingConfig(null); setRevendaConfig(null); setAtacadoPrecos([]); setPricingKey(k => k + 1); setSelecao({ exclCod: [], exclVar: [] })
      setTab('dados')
    } catch (e) { setError((e as Error).message) }
    finally { setLoading(false) }
  }, [])

  // "Atualizar modelos" — pra quando a planilha da cliente ganha modelos
  // novos depois que o projeto já foi criado (e já tem precificação feita
  // em cima dos modelos antigos). Diferente de "Novo arquivo": NUNCA troca
  // o projeto nem mexe em nenhuma linha já existente — só adiciona as
  // linhas de código que ainda não estavam aqui. currentProjectId/
  // pricingConfig/etc. continuam intocados de propósito, pra isso
  // permanecer o MESMO projeto no Histórico (autosave continua
  // sobrescrevendo o mesmo registro), e o preço/custo/nº de operações já
  // preenchidos pros modelos antigos não serem tocados.
  // Junta a planilha nova com o projeto: modelos novos entram; modelos que já
  // existem passam a usar as linhas da planilha (consumo/tecido atualizados),
  // mas a quantidade a cortar digitada no app é mantida (por modelo+variante+tecido).
  const mergeImported = (prev: FabricRow[], imported: FabricRow[]) => {
    const key = (r: FabricRow) => `${r.codigo}||${r.variante}||${r.tecido}`
    const qtdPorChave = new Map(prev.map(r => [key(r), r.qtadeACortar]))
    const qtdPorVariante = new Map(prev.map(r => [`${r.codigo}||${r.variante}`, r.qtadeACortar]))
    const existingCods = new Set(prev.map(r => r.codigo))
    const importedCods = new Set(imported.map(r => r.codigo))
    const prevPorChave = new Map(prev.map(r => [key(r), r]))
    let consumosAlterados = 0
    const atualizadas = imported.map(r => {
      if (!existingCods.has(r.codigo)) return r
      const antiga = prevPorChave.get(key(r))
      if (antiga && Math.abs((antiga.consumo || 0) - (r.consumo || 0)) > 1e-9) consumosAlterados++
      const q = qtdPorChave.get(key(r)) ?? qtdPorVariante.get(`${r.codigo}||${r.variante}`) ?? r.qtadeACortar
      return { ...r, id: antiga?.id ?? r.id, qtadeACortar: q, consumoTotal: (r.consumo || 0) * (q || 0) }
    })
    // modelos que estão no app mas não vieram na planilha continuam como estão
    const mantidas = prev.filter(r => !importedCods.has(r.codigo))
    const newCods = [...importedCods].filter(c => !existingCods.has(c))
    return { rows: [...mantidas, ...atualizadas], newCods, consumosAlterados }
  }

  // Unidade de cada tecido (kg ou metro): a da Precificação manda; sem ela, a da planilha
  const unidadesTecido = useMemo(() => {
    const out: Record<string, 'kg' | 'metro'> = {}
    Object.entries(result?.plmData?.tecidos ?? {}).forEach(([n, t]) => { out[n] = t.unidade })
    const cfgTec = (pricingConfig as { tecidos?: Record<string, { unidade?: 'kg' | 'metro' }> } | null)?.tecidos
    Object.entries(cfgTec ?? {}).forEach(([n, t]) => { if (t?.unidade) out[n] = t.unidade })
    return out
  }, [result?.plmData, pricingConfig])

  const handleUpdateModels = useCallback(async (file: File) => {
    setLoading(true); setError(null); setUpdateMsg(null)
    try {
      const imported = await importExcel(file)
      const { rows: merged, newCods, consumosAlterados } = mergeImported(rows, imported.rows)
      setRows(merged)
      // plmData/importId novos: a Precificação preenche preços que faltam e,
      // se algum preço de tecido mudou, pergunta antes de trocar.
      setResult(prev => prev ? {
        ...prev,
        extraColumns: [...new Set([...prev.extraColumns, ...imported.extraColumns])],
        plmData: imported.plmData,
        importId: imported.importId,
      } : imported)
      const partes = [
        newCods.length ? `${newCods.length} modelo(s) novo(s): ${newCods.join(', ')}` : 'nenhum modelo novo',
        consumosAlterados ? `${consumosAlterados} consumo(s) atualizado(s) nos modelos existentes` : 'consumos sem mudança',
      ]
      setUpdateMsg(`✓ Planilha aplicada — ${partes.join(' · ')}. Quantidades a cortar, preço final e Nº de Operações foram mantidos. Se algum preço de tecido mudou, a aba Precificação vai pedir sua confirmação.`)
      setTab(newCods.length ? 'dados' : 'precificacao')
    } catch (e) { setError((e as Error).message) }
    finally { setLoading(false) }
  }, [rows])

  // Usado pelo botão "Importar PLM (Excel)" da aba Precificação
  const addModelsFromFile = useCallback(async (file: File): Promise<string[]> => {
    const imported = await importExcel(file)
    const { rows: merged, newCods } = mergeImported(rows, imported.rows)
    setRows(merged)
    setResult(prev => prev ? {
      ...prev,
      extraColumns: [...new Set([...prev.extraColumns, ...imported.extraColumns])],
    } : imported)
    return newCods
  }, [rows])

  const handleUpdateQtade = useCallback((id: string, qtade: number) => {
    setRows(prev => prev.map(r =>
      r.id === id ? { ...r, qtadeACortar: qtade, consumoTotal: Math.round(r.consumo * qtade * 1000) / 1000 } : r
    ))
  }, [])

  const handleBulkUpdateQtade = useCallback((ids: string[], qtade: number) => {
    const idSet = new Set(ids)
    setRows(prev => prev.map(r =>
      idSet.has(r.id) ? { ...r, qtadeACortar: qtade, consumoTotal: Math.round(r.consumo * qtade * 1000) / 1000 } : r
    ))
  }, [])

  const handleExport = async () => {
    setExporting(true)
    try { await exportExcel(rows, clientName, colecao) } finally { setExporting(false) }
  }

  const handleReset = () => {
    setResult(null); setRows([]); setError(null); setClientName(''); setColecao('')
    setCurrentProjectId(null); setPricingConfig(null); setRevendaConfig(null); setAtacadoPrecos([]); setPricingKey(k => k + 1); setSelecao({ exclCod: [], exclVar: [] })
    localStorage.removeItem(STORAGE_KEY)
  }

  const tabs: { key: Tab; label: string; icon: React.ReactNode }[] = [
    { key: 'dados',         label: 'Dados',         icon: <Table2 size={14} /> },
    { key: 'analise',      label: 'Análise',        icon: <BarChart3 size={14} /> },
    { key: 'totais',       label: 'Totalizações',   icon: <Sigma size={14} /> },
    { key: 'precificacao', label: 'Precificação', icon: <Tag size={14} /> },
    { key: 'revenda',      label: 'Revenda',        icon: <ShoppingCart size={14} /> },
    { key: 'historico',    label: 'Histórico',      icon: <History size={14} /> },
  ]

  return (
    <div className="min-h-screen flex flex-col" style={{ background: C.bg }}>

      {/* Neon accent line */}
      <div style={{ height: 3, background: 'linear-gradient(to right, #7C6FCD, #E879A0, #F6C90E, #4ECDC4)' }} />

      {/* Header */}
      <header style={{ background: C.surface, borderBottom: `1px solid ${C.border}` }}
        className="px-6 py-3 flex items-center justify-between">
        <div className="flex items-center gap-4">
          <div className="rounded-lg px-3 py-1.5" style={{ background: '#FFFFFF' }}>
            <img src="/logo.png" alt="Samanta Gomes" className="h-9 w-auto" />
          </div>
          <div style={{ width: 1, height: 26, background: C.border }} />
          <div>
            <p className="text-sm font-medium leading-tight" style={{ color: C.text }}>
              Pré Consumo de Tecidos
            </p>
            <p className="text-xs" style={{ color: C.muted }}>aba "Tecidos de variantes"</p>
          </div>
        </div>

        <div className="flex items-center gap-3">
          {result && (
            <>
              <button onClick={handleReset}
                className="flex items-center gap-1.5 text-xs px-3 py-1.5 rounded-lg transition-colors"
                style={{ border: `1px solid ${C.border}`, color: C.muted, background: 'transparent' }}>
                <RefreshCw size={12} /> Novo arquivo
              </button>

              <input ref={updateModelsInputRef} type="file" accept=".xlsx,.xls" className="hidden"
                onChange={e => { const f = e.target.files?.[0]; if (f) handleUpdateModels(f); e.target.value = '' }} />
              <button onClick={() => updateModelsInputRef.current?.click()} disabled={loading}
                title="Importa uma planilha nova e adiciona só os modelos que ainda não estão neste projeto — não mexe no que já foi precificado"
                className="flex items-center gap-1.5 text-xs px-3 py-1.5 rounded-lg transition-colors disabled:opacity-50"
                style={{ border: `1px solid ${C.border}`, color: C.muted, background: 'transparent' }}>
                <FileUp size={12} /> Atualizar modelos
              </button>

              <button onClick={handleExport} disabled={exporting}
                className="flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-medium transition-opacity disabled:opacity-50"
                style={{ background: C.surface2, color: C.text, border: `1px solid ${C.border}` }}>
                <Download size={14} style={{ color: C.teal }} />
                {exporting ? 'Exportando...' : 'Salvar como Excel'}
              </button>

              <div style={{ width: 1, height: 26, background: C.border }} />
            </>
          )}

          {me.data && (
            <span className="text-xs" style={{ color: C.muted }}>
              {me.data.name}
            </span>
          )}
          <button onClick={() => logout.mutate()}
            className="flex items-center gap-1.5 text-xs px-3 py-1.5 rounded-lg transition-colors"
            style={{ border: `1px solid ${C.border}`, color: C.muted, background: 'transparent' }}>
            <LogOut size={12} /> Sair
          </button>
        </div>
      </header>

      <main className="flex-1 p-6 flex flex-col gap-4 max-w-screen-2xl mx-auto w-full">
        {!result ? (
          <div className="flex flex-col gap-6 max-w-xl mx-auto w-full mt-14">
            <div className="flex flex-col gap-4">
              <div className="text-center mb-2">
                <h2 className="text-2xl font-semibold" style={{ color: C.text }}>Importar Planilha</h2>
                <p className="text-sm mt-1" style={{ color: C.muted }}>
                  Selecione o arquivo Excel do cliente para iniciar a análise
                </p>
              </div>
              <UploadZone onFile={handleFile} loading={loading} />
              {error && (
                <div className="flex items-start gap-3 rounded-xl p-4 text-sm"
                  style={{ background: '#1F1215', border: '1px solid #7F1D1D' }}>
                  <AlertCircle size={17} style={{ color: '#F87171' }} className="mt-0.5 shrink-0" />
                  <div>
                    <p className="font-medium" style={{ color: '#FCA5A5' }}>Erro ao importar</p>
                    <p className="mt-0.5 whitespace-pre-line" style={{ color: '#F87171' }}>{error}</p>
                  </div>
                </div>
              )}
            </div>
            <div style={{ borderTop: `1px solid ${C.border}` }} className="pt-6">
              <HistoryTab currentProjectId={currentProjectId} onOpen={handleOpenHistoryProject} canDelete={isAdmin} />
            </div>
          </div>
        ) : (
          <>
            {/* Info bar */}
            <div className="flex items-center gap-4 rounded-xl px-4 py-3 text-sm"
              style={{ background: C.surface, border: `1px solid ${C.border}` }}>
              <CheckCircle2 size={16} style={{ color: C.teal }} className="shrink-0" />
              <div className="flex gap-6 flex-wrap items-center text-sm">
                <span style={{ color: C.muted }}>
                  Cliente:{' '}
                  <input
                    value={clientName}
                    onChange={e => setClientName(e.target.value)}
                    placeholder="—"
                    size={Math.max((clientName || '—').length, 4)}
                    className="font-semibold bg-transparent focus:outline-none border-b border-transparent hover:border-current focus:border-current transition-colors"
                    style={{ color: C.text, borderColor: undefined }}
                  />
                </span>
                <span style={{ color: C.muted }}>
                  Coleção:{' '}
                  <input
                    value={colecao}
                    onChange={e => setColecao(e.target.value)}
                    placeholder="—"
                    size={Math.max((colecao || '—').length, 4)}
                    className="font-semibold bg-transparent focus:outline-none border-b border-transparent hover:border-current focus:border-current transition-colors"
                    style={{ color: C.text }}
                  />
                </span>
                <span style={{ color: C.muted }}>
                  Registros: <strong style={{ color: C.purple }}>{rows.length}</strong>
                </span>
                <span style={{ color: C.muted }}>
                  Tecidos únicos: <strong style={{ color: C.pink }}>{new Set(rows.map(r => r.tecido)).size}</strong>
                </span>
              </div>
              <div className="ml-auto">
                <ErpLinkWidget
                  projectId={currentProjectId}
                  linkedNumber={erpQuoteNumber}
                  onLinked={(number) => setErpQuoteNumber(number)}
                />
              </div>
            </div>

            {/* Tabs */}
            <div className="flex gap-1 rounded-xl p-1 w-fit"
              style={{ background: C.surface, border: `1px solid ${C.border}` }}>
              {tabs.map(t => (
                <button key={t.key} onClick={() => setTab(t.key)}
                  className="flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-medium transition-all"
                  style={tab === t.key
                    ? { background: C.purple, color: '#fff' }
                    : { color: C.muted, background: 'transparent' }}>
                  {t.icon} {t.label}
                </button>
              ))}
            </div>

            {updateMsg && (
              <div className="flex items-start gap-3 rounded-xl p-3 text-sm"
                style={{ background: '#0F1F1A', border: `1px solid ${C.teal}` }}>
                <CheckCircle2 size={16} style={{ color: C.teal }} className="shrink-0 mt-0.5" />
                <p className="flex-1" style={{ color: C.text }}>{updateMsg}</p>
                <button onClick={() => setUpdateMsg(null)} className="text-xs shrink-0" style={{ color: C.muted }}>✕</button>
              </div>
            )}

            <div className="flex-1">
              {tab === 'dados'         && <DataTable rows={rows} onUpdate={handleUpdateQtade} onBulkUpdate={handleBulkUpdateQtade} />}
              {tab === 'analise'      && <AnalysisTab rows={rows} unidades={unidadesTecido} />}
              {tab === 'totais'       && <TotalsTab rows={rows} unidades={unidadesTecido} clientName={clientName} colecao={colecao} selecao={selecao} />}
              {tab === 'precificacao' && <PricingTab key={pricingKey} rows={rows} plmData={result?.plmData} importId={result?.importId} initialConfig={pricingConfig as Parameters<typeof PricingTab>[0]['initialConfig']} onConfigChange={setPricingConfig} onResultsChange={setAtacadoPrecos} onAddModels={addModelsFromFile} clientName={clientName} selecao={selecao} onSelecaoChange={setSelecao} />}
              {tab === 'revenda'      && <ResaleTab key={pricingKey} precos={atacadoPrecos} initialConfig={revendaConfig as Parameters<typeof ResaleTab>[0]['initialConfig']} onConfigChange={setRevendaConfig} />}
              {tab === 'historico'    && <HistoryTab currentProjectId={currentProjectId} onOpen={handleOpenHistoryProject} canDelete={isAdmin} />}
            </div>
          </>
        )}
      </main>
    </div>
  )
}

// Busca e vincula um pedido do ERP a este projeto — nasce aqui (não digita nome
// à mão do lado do ERP): busca por número/cliente, seleciona, trava.
function ErpLinkWidget({ projectId, linkedNumber, onLinked }: {
  projectId: number | null
  linkedNumber: string | null
  onLinked: (number: string) => void
}) {
  const [open, setOpen] = useState(false)
  const [search, setSearch] = useState('')
  const searchQuery = trpc.erpBridge.searchPedidos.useQuery({ search }, { enabled: open && search.length >= 2 })
  const linkPedido = trpc.erpBridge.linkPedido.useMutation({
    onSuccess: (_r, vars) => { onLinked(vars.quoteNumber); setOpen(false) },
  })

  if (linkedNumber) {
    return (
      <span className="flex items-center gap-1.5 text-xs px-3 py-1.5 rounded-lg" style={{ background: C.purpleBg, color: C.purple }}>
        <Link2 size={12} /> Pedido {linkedNumber}
      </span>
    )
  }

  if (!open) {
    return (
      <button
        onClick={() => setOpen(true)}
        disabled={!projectId}
        title={!projectId ? 'Aguardando salvar o projeto...' : undefined}
        className="flex items-center gap-1.5 text-xs px-3 py-1.5 rounded-lg transition-colors disabled:opacity-40"
        style={{ border: `1px solid ${C.border}`, color: C.muted, background: 'transparent' }}
      >
        <Link2 size={12} /> Vincular pedido do ERP
      </button>
    )
  }

  return (
    <div className="relative">
      <input
        autoFocus
        value={search}
        onChange={e => setSearch(e.target.value)}
        onBlur={() => setTimeout(() => setOpen(false), 150)}
        placeholder="Buscar pedido ou cliente..."
        className="text-xs px-3 py-1.5 rounded-lg focus:outline-none"
        style={{ background: C.surface2, border: `1px solid ${C.border}`, color: C.text, width: 220 }}
      />
      {search.length >= 2 && (
        <div className="absolute right-0 mt-1 rounded-lg overflow-hidden z-10" style={{ background: C.surface2, border: `1px solid ${C.border}`, width: 260 }}>
          {searchQuery.isFetching && (
            <div className="px-3 py-2 text-xs" style={{ color: C.muted }}>Buscando...</div>
          )}
          {searchQuery.error && (
            <div className="px-3 py-2 text-xs" style={{ color: '#F87171' }}>
              Erro: {(searchQuery.error as any)?.message ?? 'falha ao buscar no ERP.'}
            </div>
          )}
          {!searchQuery.isFetching && !searchQuery.error && searchQuery.data?.length === 0 && (
            <div className="px-3 py-2 text-xs" style={{ color: C.muted }}>
              Nenhum pedido aprovado encontrado com esse número/nome. Só aparecem pedidos raiz (sem sufixo -01, -02...) já aprovados.
            </div>
          )}
          {searchQuery.data && searchQuery.data.length > 0 && searchQuery.data.map(p => (
            <button
              key={p.id}
              onMouseDown={() => projectId && linkPedido.mutate({ projectId, quoteId: p.id, quoteNumber: p.number })}
              className="block w-full text-left px-3 py-2 text-xs hover:opacity-100"
              style={{ color: C.text, opacity: 0.85 }}
            >
              <div className="font-semibold">{p.number}</div>
              <div style={{ color: C.muted }}>{p.clientName}</div>
            </button>
          ))}
        </div>
      )}
    </div>
  )
}
