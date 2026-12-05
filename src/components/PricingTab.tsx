import { useMemo, useState, useEffect, useRef } from 'react'
import { Upload, FileText, Printer, FileSpreadsheet, ChevronDown, ChevronUp } from 'lucide-react'
import { docCliente, abrirDoc, brl, brlUnit, qtd } from '../utils/pdfCliente'
import type { FabricRow, PlmData } from '../types'
import { countOperationsByCode } from '../utils/pdfOperations'
import { extractPlmData } from '../utils/excelImport'

/* ─── Paleta ──────────────────────────────────────────────── */
const C = {
  bg:'#0A0C14', surface:'#12141F', surface2:'#1A1D2E', border:'#252A45',
  text:'#E2E8F0', muted:'#8892B0',
  purple:'#7C6FCD', purpleLt:'#9D8FE0', purpleBg:'#1E1B35',
  teal:'#4ECDC4', tealBg:'#152828',
  pink:'#E879A0', pinkBg:'#1F1220',
  yellow:'#F6C90E',
  green:'#4ADE80', greenBg:'#0F2018',
}

/* ─── Tipos ───────────────────────────────────────────────── */
interface BaseCoef  { facil:number; medio:number; dificil:number }
interface FabricCost{ preco:number; unidade:'kg'|'metro'; gramatura:number }
interface CustoItem { id:string; nome:string; qtd:number; preco:number; unidade?:string }
interface Config {
  custoCorte:number; custoMinuto:number
  impostos:number; comissao:number; frete:number; encargos:number; lucro:number
  base:        Record<string,BaseCoef>
  tecidos:     Record<string,FabricCost>
  dificuldade: Record<string,'FACIL'|'MEDIO'|'DIFICIL'>
  outrosCustos:Record<string,CustoItem[]>
  outrosCustosGlobais: CustoItem[]      // aplicados a todos os produtos
  nrOp:        Record<string,number>
  precoReal:   Record<string,number>   // preço de venda aprovado por código
  lastPlmImportId?: string
  proposta?: PropostaInfo
  propostas?: PropostaSalva[]
}
interface LinhaProposta { cod:string; tipo:string; cores:{nome:string;qtd:number}[]; preco:number; qtd:number; total:number }
interface PropostaSalva {
  id:string; nome:string; criadaEm:string; atualizadaEm:string
  exclVar:string[]            // seleção de modelos/cores (o que ficou desmarcado)
  info:PropostaInfo           // cliente, condições, responsabilidades…
  colecao:string
  linhas:LinhaProposta[]      // valores como foram enviados (pra reimprimir igual)
  totalPecas:number; totalValor:number
}
interface PropostaInfo {
  cliente:string; contato:string; numero:string; validadeDias:number
  prazoEntrega:string; condicaoPagamento:string; observacoes:string
  ocultarSemQtd:boolean
  frete?:string; tag?:string; transfer?:string
}
const OPC_FRETE=['Por conta do cliente','Por nossa conta']
const OPC_TAG=['Envio de tag e prendedor de tag é responsabilidade do cliente','Tag e prendedor de tag inclusos (por nossa conta)','Não se aplica']
const OPC_TRANSFER=['Desenvolvido por nós','Enviado pelo cliente','Não se aplica']

const BASE_DEFAULT:Record<string,BaseCoef> = {
  BERMUDA:{facil:.60,medio:.70,dificil:.80}, BIQUINE:{facil:.60,medio:.70,dificil:.80},
  BLUSA:{facil:.60,medio:.70,dificil:.80},   BODY:{facil:.60,medio:.70,dificil:.80},
  CALCINHA:{facil:.50,medio:.60,dificil:.70},CAMISOLA:{facil:.60,medio:.70,dificil:.80},
  CASACO:{facil:.60,medio:.70,dificil:.80},  LEGGING:{facil:.55,medio:.60,dificil:.65},
  MACAQUINHO:{facil:.60,medio:.70,dificil:.80},MAIO:{facil:.60,medio:.70,dificil:.80},
  SHORT:{facil:.60,medio:.70,dificil:.80},   'SHORT DOOL':{facil:.60,medio:.70,dificil:.80},
  SOUTIEN:{facil:.60,medio:.70,dificil:.80}, TOP:{facil:.60,medio:.70,dificil:.80},
  VESTIDO:{facil:.60,medio:.70,dificil:.80},
  // Adicionados: faltavam na tabela e caíam no fallback 0 (min/op sempre 0
  // pra qualquer peça desses tipos, mesmo digitando Nº Operações)
  REGATA:{facil:.60,medio:.70,dificil:.80},  JAQUETA:{facil:.60,medio:.70,dificil:.80},
  COLETE:{facil:.60,medio:.70,dificil:.80},  CALCA:{facil:.60,medio:.70,dificil:.80},
}

const OC_GLOBAL_DEFAULT:CustoItem[] = [
  {id:uid(),nome:'Linha/fio',                            qtd:1,preco:1.5},
  {id:uid(),nome:'Embalagem produto',                    qtd:1,preco:1},
  {id:uid(),nome:'Etiqueta composição termocolante',     qtd:1,preco:1},
  {id:uid(),nome:'Kit (durex/etq interna e adesiva/papel)',qtd:1,preco:1},
  {id:uid(),nome:'Lacre cordão',                         qtd:1,preco:1},
  {id:uid(),nome:'Embalagem de envio',                   qtd:1,preco:2},
]

const DEFAULT:Config = {
  custoCorte:2, custoMinuto:1.10,
  impostos:6, comissao:5, frete:4, encargos:4, lucro:20,
  base:BASE_DEFAULT, tecidos:{}, dificuldade:{}, outrosCustos:{}, outrosCustosGlobais:OC_GLOBAL_DEFAULT, nrOp:{}, precoReal:{},
}

const SUGESTOES = [
  'Linha/fio','Embalagem produto','Embalagem de envio','Etiqueta composição termocolante',
  'Etiqueta marca','Etiqueta preço','Kit (durex/etq interna/papel)','Lacre cordão',
  'Termocolante','Transfer','Botão','Zíper','Elástico','Outro',
]

/* ─── Helpers ─────────────────────────────────────────────── */
const R$  = (n:number) => n.toLocaleString('pt-BR',{style:'currency',currency:'BRL'})
const pct = (n:number) => n.toFixed(2)+'%'
function uid(){ return Math.random().toString(36).slice(2,9) }

function NInput({v,set,step=0.01,color=C.text,bg=C.surface2,w='w-24'}:{
  v:number;set:(n:number)=>void;step?:number;color?:string;bg?:string;w?:string
}){
  return(
    <input type="number" step={step} value={v} min={0}
      onChange={e=>set(Number(e.target.value))} onFocus={e=>e.target.select()}
      className={`${w} rounded px-2 py-1 text-sm font-semibold text-right focus:outline-none
        [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none
        [&::-webkit-inner-spin-button]:appearance-none`}
      style={{background:bg,border:`1px solid ${C.border}`,color}}/>
  )
}

/* ─── Lista editável de "Outros Custos" ───────────────────── */
function OutrosCustosList({items,onChange}:{
  items:CustoItem[]; onChange:(fn:(arr:CustoItem[])=>CustoItem[])=>void
}){
  return(
    <>
      {items.map((item,idx)=>(
        <div key={item.id} className="flex items-center gap-3 px-5 py-1.5"
          style={{borderBottom:`1px solid ${C.border}`}}>
          <input list="sug-oc" value={item.nome}
            onChange={e=>onChange(arr=>arr.map((x,i)=>i===idx?{...x,nome:e.target.value}:x))}
            className="flex-1 rounded px-2 py-1 text-sm focus:outline-none"
            style={{background:C.surface2,border:`1px solid ${C.border}`,color:C.text}}
            placeholder="Nome do item"/>
          <div className="flex items-center gap-1">
            <span className="text-xs" style={{color:C.muted}}>Qtd</span>
            <NInput v={item.qtd} set={v=>onChange(arr=>arr.map((x,i)=>i===idx?{...x,qtd:v}:x))}
              step={1} color={C.text} bg={C.surface2} w="w-14"/>
          </div>
          <div className="flex items-center gap-1">
            <span className="text-xs" style={{color:C.muted}}>R$</span>
            <NInput v={item.preco} set={v=>onChange(arr=>arr.map((x,i)=>i===idx?{...x,preco:v}:x))}
              step={0.01} color={C.yellow} bg="#1C1A0E" w="w-24"/>
          </div>
          <span className="text-sm font-semibold w-20 text-right" style={{color:C.yellow}}>
            {R$(item.qtd*item.preco)}
          </span>
          <button onClick={()=>onChange(arr=>arr.filter((_,i)=>i!==idx))}
            className="text-xs px-2 py-0.5 rounded" style={{color:C.pink,background:C.pinkBg}}>
            ✕
          </button>
        </div>
      ))}
      <div className="px-5 py-2" style={{borderBottom:`1px solid ${C.border}`}}>
        <button onClick={()=>onChange(arr=>[...arr,{id:uid(),nome:'',qtd:1,preco:0}])}
          className="text-xs px-3 py-1.5 rounded-lg font-medium"
          style={{color:C.teal,border:`1px solid ${C.teal}`,background:C.tealBg}}>
          + Adicionar custo
        </button>
      </div>
    </>
  )
}

/* ─── Linha de custo na ficha ─────────────────────────────── */
function Row({label,value,sub,bold,accent}:{label:string;value:string;sub?:string;bold?:boolean;accent?:string}){
  return(
    <div className="flex items-baseline justify-between py-1.5 px-4"
      style={{borderBottom:`1px solid ${C.border}`}}>
      <div>
        <span style={{color:bold?C.text:C.muted,fontWeight:bold?600:400,fontSize:'0.875rem'}}>{label}</span>
        {sub&&<span className="ml-2 text-xs" style={{color:C.muted}}>{sub}</span>}
      </div>
      <span style={{color:accent??C.text,fontWeight:bold?700:500,fontSize:bold?'1rem':'0.875rem'}}>
        {value}
      </span>
    </div>
  )
}

/* ─── Componente principal ────────────────────────────────── */
export interface AtacadoPreco { cod:string; tipo:string; precoAtacado:number; totalPecas:number }

interface Props {
  rows:FabricRow[]; plmData?:PlmData; importId?:string
  initialConfig?:Partial<Config>|null; onConfigChange?:(cfg:Config)=>void
  onResultsChange?:(precos:AtacadoPreco[])=>void
  onAddModels?:(file:File)=>Promise<string[]>
  clientName?:string
  // seleção de modelos/cores guardada fora da aba (usada também nas Totalizações)
  selecao?:Selecao; onSelecaoChange?:(s:Selecao)=>void
}
export interface Selecao { exclCod:string[]; exclVar:string[] }

export default function PricingTab({rows,plmData,importId,initialConfig,onConfigChange,onResultsChange,onAddModels,clientName,selecao,onSelecaoChange}:Props){
  const plmRef  = useRef<HTMLInputElement>(null)
  const pdfRef  = useRef<HTMLInputElement>(null)
  const [cfg,setCfg] = useState<Config>(()=>{
    if(initialConfig){
      const p=initialConfig
      return{...DEFAULT,...p,
        base:{...BASE_DEFAULT,...(p.base??{})},
        outrosCustos:p.outrosCustos??{},
        outrosCustosGlobais:p.outrosCustosGlobais??OC_GLOBAL_DEFAULT,
        nrOp:p.nrOp??{},
        precoReal:p.precoReal??{},
        tecidos:p.tecidos??{},
      }
    }
    // Tenta versão atual, depois versões anteriores para migrar dados — mas só
    // aproveita daqui as configurações de verdade GLOBAIS (coeficientes de
    // mão de obra, custo de corte/minuto, despesas, outros custos "todos os
    // produtos"). tecidos/outrosCustos/dificuldade são indexados por nome de
    // tecido ou Tipo Peça ("Top", "Bermuda"...), que se repete entre
    // clientes diferentes — herdar esses campos do último projeto aberto
    // fazia um projeto novo nascer com aviamento/preço de tecido de OUTRO
    // cliente que por acaso tem peça do mesmo tipo (ex.: "Transfer Storm"
    // de um projeto vazando pro "Top" de um projeto de lingerie sem relação
    // nenhuma). nrOp/precoReal são por código de modelo — também por
    // projeto, nunca globais. Começam vazios; o import do PLM desse projeto
    // é quem deve preenchê-los, não o cofre do projeto anterior.
    for(const key of ['prec-v9','prec-v8','prec-v7','prec-v6','prec-v5','precificacao-v4','precificacao-v3']){
      try{
        const s=localStorage.getItem(key)
        if(s){
          const p=JSON.parse(s)
          return{...DEFAULT,...p,
            base:{...BASE_DEFAULT,...(p.base??{})},
            outrosCustos:{},
            outrosCustosGlobais:p.outrosCustosGlobais??OC_GLOBAL_DEFAULT,
            nrOp:{},
            precoReal:{},
            tecidos:{},
            dificuldade:{},
            lastPlmImportId:undefined,
            // propostas salvas são do projeto, não vazam pra um projeto novo
            propostas:[],
          }
        }
      }catch{}
    }
    return DEFAULT
  })
  const [openSettings,setOpenSettings] = useState(false)
  const [toast,setToast] = useState<{msg:string;ok:boolean}|null>(null)
  const [selectedCod,setSelectedCod] = useState<string|null>(null)
  // Seleção do que entra nos relatórios: modelos desmarcados e cores
  // (variantes) desmarcadas, chave "cod::variante". Vazio = tudo entra.
  const [exclCod,setExclCod] = useState<Set<string>>(()=>new Set(selecao?.exclCod??[]))
  const [exclVar,setExclVar] = useState<Set<string>>(()=>new Set(selecao?.exclVar??[]))
  useEffect(()=>{onSelecaoChange?.({exclCod:[...exclCod],exclVar:[...exclVar]})
  // eslint-disable-next-line react-hooks/exhaustive-deps
  },[exclCod,exclVar])
  const [openMontar,setOpenMontar] = useState(false)
  const [openProposta,setOpenProposta] = useState(false)
  const [openSalvas,setOpenSalvas] = useState(false)
  const [ativaId,setAtivaId] = useState<string|null>(null)
  const [nomeSim,setNomeSim] = useState('')
  const [modoSalvar,setModoSalvar] = useState(false)
  // Tecidos cujo preço/unidade na planilha nova é diferente do que está no app
  const [difTecidos,setDifTecidos] = useState<{nome:string;atual:FabricCost;novo:FabricCost;aplicar:boolean}[]>([])
  const toggleSet=(set:Set<string>,k:string)=>{const n=new Set(set);n.has(k)?n.delete(k):n.add(k);return n}

  useEffect(()=>{localStorage.setItem('prec-v9',JSON.stringify(cfg)); onConfigChange?.(cfg)},[cfg])

  const uniqTecidos = useMemo(()=>[...new Set(rows.map(r=>r.tecido))].filter(Boolean).sort(),[rows])
  const uniqPecas   = useMemo(()=>[...new Set(rows.map(r=>r.tipoPeca))].filter(Boolean).sort(),[rows])
  const uniqCodigos = useMemo(()=>{
    const m=new Map<string,FabricRow[]>()
    rows.forEach(r=>{if(!m.has(r.codigo))m.set(r.codigo,[]);m.get(r.codigo)!.push(r)})
    return [...m.entries()].sort(([a],[b])=>a.localeCompare(b))
  },[rows])

  // Auto-init
  useEffect(()=>{
    setCfg(p=>{
      const n={...p,tecidos:{...p.tecidos},dificuldade:{...p.dificuldade},
               outrosCustos:{...p.outrosCustos},nrOp:{...p.nrOp},precoReal:{...p.precoReal}}
      let ch=false
      if(!n.outrosCustosGlobais){n.outrosCustosGlobais=OC_GLOBAL_DEFAULT;ch=true}
      uniqTecidos.forEach(t=>{if(!n.tecidos[t]){n.tecidos[t]={preco:0,unidade:'kg',gramatura:200};ch=true}})
      uniqPecas.forEach(p=>{
        if(!n.dificuldade[p]){n.dificuldade[p]='MEDIO';ch=true}
        if(!n.outrosCustos[p]){n.outrosCustos[p]=[];ch=true}
      })
      uniqCodigos.forEach(([c])=>{if(n.nrOp[c]===undefined){n.nrOp[c]=0;ch=true}})
      // Remove itens de "Outros Custos" duplicados (mesmo nome) que tenham
      // ficado de importações anteriores ao filtro de duplicidade
      const dedupe=(items:CustoItem[])=>{
        const seen=new Set<string>(); const out:CustoItem[]=[]
        for(const it of items){ if(seen.has(it.nome)) continue; seen.add(it.nome); out.push(it) }
        return out
      }
      Object.keys(n.outrosCustos).forEach(tp=>{
        const dd=dedupe(n.outrosCustos[tp])
        if(dd.length!==n.outrosCustos[tp].length){n.outrosCustos[tp]=dd;ch=true}
      })
      if(n.outrosCustosGlobais){
        const dd=dedupe(n.outrosCustosGlobais)
        if(dd.length!==n.outrosCustosGlobais.length){n.outrosCustosGlobais=dd;ch=true}
      }
      return ch?n:p
    })
    if(uniqCodigos.length>0&&!selectedCod) setSelectedCod(uniqCodigos[0][0])
  },[uniqTecidos,uniqPecas,uniqCodigos])

  const setG  =<K extends keyof Config>(k:K,v:Config[K])=>setCfg(p=>({...p,[k]:v}))
  const setTec=(t:string,f:keyof FabricCost,v:number|string)=>
    setCfg(p=>({...p,tecidos:{...p.tecidos,[t]:{...p.tecidos[t],[f]:v}}}))
  const setOC =(peca:string,fn:(arr:CustoItem[])=>CustoItem[])=>
    setCfg(p=>({...p,outrosCustos:{...p.outrosCustos,[peca]:fn(p.outrosCustos[peca]??[])}}))
  const setOCG=(fn:(arr:CustoItem[])=>CustoItem[])=>
    setCfg(p=>({...p,outrosCustosGlobais:fn(p.outrosCustosGlobais??[])}))

  const getCoef=(tipo:string,dif:'FACIL'|'MEDIO'|'DIFICIL')=>{
    const up=tipo.toUpperCase()
    // Prioriza correspondência exata (evita ambiguidade quando dois tipos
    // parecidos, ex. "REGATA" e "REGATA NADADOR", têm entradas próprias)
    const exact=Object.keys(cfg.base).find(x=>x===up)
    const k=exact??Object.keys(cfg.base).find(x=>up.includes(x)||x.includes(up))
    return k?cfg.base[k][dif.toLowerCase() as keyof BaseCoef]:0
  }
  // Tipo de peça sem nenhuma entrada correspondente na tabela de coeficientes
  // (min/op sempre sai 0 pra ele, não importa o Nº de Operações digitado)
  const tipoSemCoef=(tipo:string)=>{
    const up=tipo.toUpperCase()
    return !Object.keys(cfg.base).some(x=>x===up||up.includes(x)||x.includes(up))
  }

  // Acha a chave de outrosCustos/dificuldade que corresponde a esse tipo de
  // peça, tolerando maiúscula/minúscula e espaço — proteção extra pra dados
  // que já foram importados antes de canonTipo existir, e cujo
  // cfg.outrosCustos pode ter ficado salvo com uma grafia diferente da do
  // tipoPeca atual dessa linha.
  const findTipoKey=(dict:Record<string,unknown>,tipo:string):string|undefined=>{
    if(dict[tipo]!==undefined) return tipo
    const target=tipo.trim().toUpperCase()
    return Object.keys(dict).find(k=>k.trim().toUpperCase()===target)
  }

  const precoPorKg=useMemo(()=>{
    const r:Record<string,number>={}
    Object.entries(cfg.tecidos).forEach(([t,c])=>
      r[t]=c.unidade==='kg'?c.preco:c.gramatura>0?c.preco/(c.gramatura/1000):0)
    return r
  },[cfg.tecidos])

  const totalDesp=cfg.impostos+cfg.comissao+cfg.frete+cfg.encargos+cfg.lucro

  /* ── Cálculo por código ──────────────────────────── */
  const calcModel=(cod:string,crs:FabricRow[])=>{
    const tipo  = crs[0].tipoPeca
    const dif   = cfg.dificuldade[findTipoKey(cfg.dificuldade,tipo)??tipo]??'MEDIO'
    const coef  = getCoef(tipo,dif)
    const nr    = cfg.nrOp[cod]??0
    const tempo = nr*coef

    const fabricsMap=new Map<string,number>()
    crs.forEach(r=>{
      if(fabricsMap.has(r.tecido)) return
      // A aba "Tecidos" do PLM traz a quantidade já em Kg por referência —
      // usa ela quando disponível, já que o Consumo da aba "Tecidos de
      // variantes" às vezes vem em metro em vez de Kg pro mesmo tecido.
      const doPlm=plmData?.consumoPorCodigo?.[cod]?.[r.tecido]
      fabricsMap.set(r.tecido,doPlm??r.consumo)
    })
    const tecidoItens=[...fabricsMap.entries()].map(([t,c])=>{
      const tc=cfg.tecidos[t]
      const preco=tc?.preco??0
      // Multiplica sempre na mesma unidade em que o consumo foi informado
      // (Kg ou Metro) — precoPorKg é só um preço equivalente pra comparação
      // visual, nunca deve ser usado aqui, senão um tecido cotado em metro
      // teria seu consumo (em metro) multiplicado como se fosse Kg.
      return{tecido:t, consumo:c, preco, unidade:tc?.unidade??'kg', total:c*preco}
    })
    const custoTecido=tecidoItens.reduce((s,i)=>s+i.total,0)

    const ocItensGlobais=cfg.outrosCustosGlobais??[]
    const ocItensTipo=cfg.outrosCustos[findTipoKey(cfg.outrosCustos,tipo)??tipo]??[]
    const ocItens=[...ocItensGlobais,...ocItensTipo]
    const custoOC=ocItens.reduce((s,i)=>s+i.qtd*i.preco,0)

    const custoMP   = custoTecido+custoOC
    const custoMOD  = cfg.custoCorte+tempo*cfg.custoMinuto
    const custoTotal= custoMP+custoMOD
    const fator     = 1-totalDesp/100
    const precoProp = fator>0?custoTotal/fator:0
    const markup    = custoTotal>0?precoProp/custoTotal:0
    const precoReal = cfg.precoReal[cod]??precoProp
    const lucroReal = precoReal>0?((precoReal-custoTotal)/precoReal)*100:0

    // Total de peças cortadas (soma da QTADE À CORTAR por variante, sem somar
    // de novo a cada tecido/aviamento que compõe a mesma variante — cada um
    // tem seu próprio campo "Cor", diferente do da peça)
    const variantMap=new Map<string,number>()
    crs.forEach(r=>{
      const variante=r.variante||'(sem variante)'
      variantMap.set(variante,Math.max(variantMap.get(variante)??0,r.qtadeACortar))
    })
    const totalPecas=[...variantMap.values()].reduce((s,v)=>s+v,0)
    const valorTotalCliente=totalPecas*precoReal
    const variantes=[...variantMap.entries()].map(([nome,qtd])=>({nome,qtd}))

    return{tipo,dif,coef,nr,tempo,tecidoItens,ocItens,ocItensGlobais,ocItensTipo,custoTecido,custoOC,
           custoMP,custoMOD,custoTotal,precoProp,markup,precoReal,lucroReal,totalPecas,valorTotalCliente,variantes}
  }

  const allResults=useMemo(()=>
    uniqCodigos.map(([cod,crs])=>({cod,...calcModel(cod,crs)}))
  // eslint-disable-next-line react-hooks/exhaustive-deps
  ,[uniqCodigos,cfg,precoPorKg,totalDesp])

  // Só o que está marcado: modelos selecionados, com a quantidade e o valor
  // recalculados apenas pelas cores selecionadas.
  const reportResults=useMemo(()=>
    allResults.filter(r=>!exclCod.has(r.cod)).map(r=>{
      const vs=r.variantes.filter(v=>!exclVar.has(`${r.cod}::${v.nome}`))
      const totalPecas=vs.reduce((s,v)=>s+v.qtd,0)
      return{...r,variantesSel:vs,totalPecas,valorTotalCliente:totalPecas*r.precoReal}
    }).filter(r=>r.variantesSel.length>0)
  ,[allResults,exclCod,exclVar])
  // Colunas da tabela "Montar relatório": cores da coleção, agrupando
  // grafias iguais com maiúscula/minúscula diferente (ex. "Café torrado")
  const normCor=(n:string)=>n.trim().toLowerCase()
  const coresColecao=useMemo(()=>{
    const m=new Map<string,string>()
    allResults.forEach(r=>r.variantes.forEach(v=>{if(!m.has(normCor(v.nome)))m.set(normCor(v.nome),v.nome)}))
    return [...m.entries()].map(([key,nome])=>({key,nome})).sort((a,b)=>a.nome.localeCompare(b.nome))
  },[allResults])
  // Liga/desliga uma coluna inteira (a cor em todos os modelos)
  const toggleCorColuna=(key:string)=>{
    const ks=allResults.flatMap(r=>r.variantes.filter(v=>normCor(v.nome)===key).map(v=>`${r.cod}::${v.nome}`))
    const todasOn=ks.every(k=>!exclVar.has(k))
    setExclVar(s=>{const n=new Set(s);ks.forEach(k=>todasOn?n.add(k):n.delete(k));return n})
  }
  const selecaoParcial=reportResults.length!==allResults.length||
    reportResults.some(r=>r.variantesSel.length!==r.variantes.length)

  useEffect(()=>{
    onResultsChange?.(allResults.map(r=>({cod:r.cod,tipo:r.tipo,precoAtacado:r.precoReal,totalPecas:r.totalPecas})))
  // eslint-disable-next-line react-hooks/exhaustive-deps
  },[allResults])

  const toast_=(msg:string,ok=true)=>{setToast({msg,ok});setTimeout(()=>setToast(null),msg.length>90?9000:4000)}

  // A aba "Tecidos de variantes" (de onde vem o Tipo Peça de cada modelo) e
  // as abas "Aviamentos"/"Outros custos" (de onde vem o Tipo Peça dos
  // aviamentos) são preenchidas à mão, separadamente, no PLM — então o
  // mesmo tipo de peça pode vir escrito com maiúscula/minúscula ou espaço
  // diferente em cada uma ("Short 2 em 1" vs "SHORT 2 EM 1 "). Como
  // cfg.outrosCustos[tipo] é uma busca exata por string, essa diferença
  // fazia o aviamento simplesmente não aparecer pra aquele modelo, sem
  // nenhum erro. Aqui a gente usa sempre a grafia que já aparece nas linhas
  // do modelo (rows) como a canônica, pra garantir que bate exatamente com
  // o que calcModel vai usar depois.
  const canonTipo=(tp:string):string=>{
    const target=tp.trim().toUpperCase()
    const match=rows.find(r=>r.tipoPeca.trim().toUpperCase()===target)
    return match?match.tipoPeca.trim():tp.trim()
  }

  /* ── Importar/aplicar dados de PLM (preços de tecido e outros custos) ── */
  const applyPlmData=(plm:PlmData)=>{
    const hasData=Object.keys(plm.tecidos).length>0||Object.keys(plm.outrosCustos).length>0
    if(!hasData) return false
    setCfg(p=>{
      const nt={...p.tecidos}
      Object.entries(plm.tecidos).forEach(([nome,info])=>{
        if(!nt[nome]) nt[nome]=info   // existentes com preço diferente: confirmação em difTecidos
      })
      // Substitui (não acumula) os aviamentos de cada tipo de peça pelos do
      // arquivo importado — a config de precificação persiste num cofre
      // global (prec-v9), então sem isso sobras de um cliente antigo
      // ficavam grudadas nos imports seguintes.
      const mergedOC={...p.outrosCustos}
      Object.entries(plm.outrosCustos).forEach(([tp,itens])=>{
        mergedOC[canonTipo(tp)]=itens.map(i=>({id:uid(),...i}))
      })
      return{...p,tecidos:nt,outrosCustos:mergedOC}
    })
    return true
  }

  // Versão do apply automático que só PREENCHE o que ainda não existe —
  // nunca sobrescreve preço de tecido/custo que já estava configurado.
  // Pro primeiro import de um projeto novo (tecidos/outrosCustos vazios)
  // isso se comporta exatamente igual ao applyPlmData normal; só muda
  // quando já tem dado configurado — caso do botão "Atualizar modelos" do
  // App.tsx, que precisa trazer preço dos tecidos novos sem arriscar
  // sobrescrever o preço de um tecido que um modelo antigo já usa e que
  // ela já ajustou manualmente.
  const applyPlmDataFillGaps=(plm:PlmData)=>{
    const newTecidos=Object.entries(plm.tecidos).filter(([nome])=>!cfg.tecidos[nome])
    const newOutrosCustos=Object.entries(plm.outrosCustos)
      .map(([tp,itens])=>[canonTipo(tp),itens] as const)
      .filter(([tp])=>!cfg.outrosCustos[tp])
    if(newTecidos.length===0&&newOutrosCustos.length===0) return false
    setCfg(p=>{
      const nt={...p.tecidos}
      newTecidos.forEach(([nome,info])=>{nt[nome]=info})
      const mergedOC={...p.outrosCustos}
      newOutrosCustos.forEach(([tp,itens])=>{mergedOC[tp]=itens.map(i=>({id:uid(),...i}))})
      return{...p,tecidos:nt,outrosCustos:mergedOC}
    })
    return true
  }

  const verificarDifTecidos=(plm:PlmData)=>{
    const difs=Object.entries(plm.tecidos)
      .filter(([nome,novo])=>{const a=cfg.tecidos[nome];return a&&(Math.abs(a.preco-novo.preco)>0.0001||a.unidade!==novo.unidade)})
      .map(([nome,novo])=>({nome,atual:cfg.tecidos[nome],novo,aplicar:true}))
    setDifTecidos(difs)
    return difs.length
  }
  const aplicarDifTecidos=()=>{
    const sel=difTecidos.filter(d=>d.aplicar)
    setCfg(p=>{const nt={...p.tecidos};sel.forEach(d=>{nt[d.nome]={...d.novo,gramatura:p.tecidos[d.nome]?.gramatura??d.novo.gramatura}});return{...p,tecidos:nt}})
    setDifTecidos([])
    toast_(sel.length?`✓ Preço atualizado em ${sel.length} tecido(s).`:'Preços do app mantidos.')
  }

  // Aplica automaticamente os dados de PLM já presentes no arquivo importado na aba "Dados"
  useEffect(()=>{
    if(!importId||!plmData) return
    if(cfg.lastPlmImportId===importId) return
    const applied=applyPlmDataFillGaps(plmData)
    setCfg(p=>({...p,lastPlmImportId:importId}))
    verificarDifTecidos(plmData)
    if(applied) toast_('✓ Preços de tecido e outros custos carregados automaticamente do arquivo importado.')
  // eslint-disable-next-line react-hooks/exhaustive-deps
  },[importId])

  const handlePlm=async(file:File)=>{
    try{
      const{read}=await import('xlsx')
      const wb=read(await file.arrayBuffer())
      if(!wb.Sheets['Tecidos']){toast_('Aba "Tecidos" não encontrada.',false);return}
      const plm=extractPlmData(wb)
      applyPlmData(plm)
      verificarDifTecidos(plm)
      let novos:string[]=[]
      try{ novos=await onAddModels?.(file)??[] }catch{ /* sem aba de variantes: só preços */ }
      toast_(novos.length>0
        ? `✓ PLM importado — preços atualizados e ${novos.length} modelo(s) novo(s) adicionado(s): ${novos.join(', ')}. Preencha a quantidade a cortar deles na aba Dados.`
        : '✓ PLM importado — preços de tecido e outros custos atualizados. Nenhum modelo novo na planilha.')
    }catch{toast_('Erro ao ler PLM.',false)}
  }

  const handlePdf=async(file:File)=>{
    window.open(URL.createObjectURL(file),'_blank')
    try{
      const counts=await countOperationsByCode(file)
      // Comparação sem diferenciar maiúsc./minúsc. — o PDF já normaliza pra
      // maiúsculo, mas se algum dia o Excel importado tiver o código em
      // outra caixa, ainda assim bate; grava sempre com a grafia canônica
      // do código já cadastrado (uniqCodigos), nunca a do PDF.
      const codigoPorChaveNormalizada=new Map(uniqCodigos.map(([cod])=>[cod.toUpperCase(),cod]))
      const matched=Object.entries(counts)
        .map(([cod,n])=>[codigoPorChaveNormalizada.get(cod.toUpperCase()),n] as const)
        .filter((entry):entry is [string,number]=>entry[0]!==undefined)
      if(matched.length===0){
        const foundCods=Object.keys(counts)
        // Diferencia "não achei tabela de sequência nenhuma no PDF" de "achei,
        // mas é de outros modelos" — a segunda mensagem genérica fazia parecer
        // que a leitura tinha quebrado, quando na real o PDF só documentava
        // modelos diferentes dos que estão carregados neste projeto agora.
        toast_(
          foundCods.length>0
            ? `PDF aberto — encontrei sequência operacional pra ${foundCods.join(', ')}, mas nenhum desses modelos está carregado neste projeto. Confira se é o PDF certo pra essa planilha.`
            : 'PDF aberto — não encontrei nenhuma tabela de sequência operacional reconhecível neste arquivo.',
          false
        )
        return
      }
      setCfg(p=>({...p,nrOp:{...p.nrOp,...Object.fromEntries(matched)}}))
      toast_(`✓ Nº de Operações atualizado para ${matched.length} modelo(s): ${matched.map(([cod,n])=>`${cod} (${n})`).join(', ')}`)
    }catch{
      toast_('PDF aberto — não consegui ler as operações automaticamente, preencha o Nº Op manualmente.',false)
    }
  }

  /* ── Print modelo ────────────────────────────────── */
  const printModel=(cod:string,m:ReturnType<typeof calcModel>,colecao:string)=>{
    const w=window.open('','_blank','width=820,height=960')
    if(!w) return
    const logoUrl=`${window.location.origin}/logo.png`
    w.document.write(`<!DOCTYPE html><html><head>
<meta charset="utf-8">
<title>Ficha de Custo — ${cod}</title>
<style>
  *{margin:0;padding:0;box-sizing:border-box}
  body{font-family:'Segoe UI',Arial,sans-serif;color:#1C1C1E;background:#fff;padding:36px 40px;font-size:12.5px;line-height:1.5}
  /* ── Header ── */
  .header{display:flex;justify-content:space-between;align-items:center;margin-bottom:0;padding-bottom:18px;border-bottom:3px solid #1C1C1E}
  .logo-wrap{background:#fff;padding:6px 10px;border:1px solid #E5E5E5;border-radius:4px;display:inline-flex;align-items:center}
  .logo-wrap img{height:38px;width:auto;display:block}
  .ref{text-align:right}
  .ref .doc-title{font-size:10px;font-weight:600;letter-spacing:2px;text-transform:uppercase;color:#999;margin-bottom:4px}
  .ref h2{font-size:26px;font-weight:800;letter-spacing:-0.5px;color:#1C1C1E}
  .ref p{color:#666;font-size:11px;margin-top:2px}
  /* ── Accent bar ── */
  .accent-bar{height:3px;background:linear-gradient(to right,#C9A96E,#E8D5B0,#C9A96E);margin-bottom:22px}
  /* ── Sections ── */
  .section{margin-bottom:14px}
  .section-title{display:flex;align-items:center;gap:8px;padding:7px 12px;background:#F7F5F2;border-left:4px solid #C9A96E;font-size:10px;font-weight:700;letter-spacing:1.5px;text-transform:uppercase;color:#4A3728;margin-bottom:0}
  .row{display:flex;justify-content:space-between;align-items:center;padding:5px 12px;border-bottom:1px solid #F0EDEA}
  .row.sub{padding-left:24px;color:#555;font-size:12px}
  .row.subtotal{background:#FAF8F5;font-weight:600;font-size:12.5px;color:#1C1C1E}
  /* ── Totals ── */
  .row.custo-total{background:#1C1C1E;color:#fff;font-weight:700;font-size:14px;padding:10px 14px;margin:16px 0 16px}
  /* ── Pricing ── */
  .row.price-proposto{background:#F7F5F2;color:#666;font-size:12px;padding:7px 14px}
  .row.markup{background:#FAF8F5;color:#888;font-size:11.5px;padding:5px 14px}
  .row.price-real{background:linear-gradient(135deg,#C9A96E 0%,#B8864E 100%);color:#fff;font-size:20px;font-weight:800;padding:14px 14px;letter-spacing:-0.3px;border-radius:2px;margin-top:2px}
  .row.price-real .label{display:flex;flex-direction:column}
  .row.price-real .label small{font-size:9px;font-weight:400;letter-spacing:1.5px;text-transform:uppercase;opacity:.85;margin-bottom:1px}
  .row.lucro-real{background:#FBF8F3;color:#8C6D46;font-size:12px;padding:6px 14px;border:1px solid #EAD9BF;border-top:none}
  /* ── Note ── */
  .note{font-size:10px;color:#999;display:block;line-height:1.3}
  /* ── Footer ── */
  .footer{margin-top:28px;padding-top:10px;border-top:1px solid #E5E5E5;font-size:9.5px;color:#BBBBBB;display:flex;justify-content:space-between}
  @media print{body{padding:20px 24px}button{display:none}.row.custo-total{-webkit-print-color-adjust:exact;print-color-adjust:exact}.row.price-real{-webkit-print-color-adjust:exact;print-color-adjust:exact}.section-title{-webkit-print-color-adjust:exact;print-color-adjust:exact}}
</style>
</head><body>

<div class="header">
  <div class="logo-wrap"><img src="${logoUrl}" alt="Samanta Gomes"/></div>
  <div class="ref">
    <div class="doc-title">Ficha de Custo</div>
    <h2>REF ${cod}</h2>
    <p>${m.tipo} &nbsp;·&nbsp; Coleção ${colecao}</p>
    <p>Dificuldade: ${m.dif==='FACIL'?'Fácil':m.dif==='MEDIO'?'Médio':'Difícil'}</p>
  </div>
</div>
<div class="accent-bar"></div>

<div class="section">
  <div class="section-title">Matéria Prima — Tecidos</div>
  ${m.tecidoItens.map(i=>`
  <div class="row sub">
    <span>${i.tecido}<span class="note">${i.consumo.toFixed(3)} ${i.unidade==='metro'?'m':'kg'} × ${R$(i.preco)}/${i.unidade==='metro'?'m':'kg'}</span></span>
    <span>${R$(i.total)}</span>
  </div>`).join('')}
  <div class="row subtotal"><span>Subtotal Tecidos</span><span>${R$(m.custoTecido)}</span></div>
</div>

${m.ocItens.length>0?`<div class="section">
  <div class="section-title">Outros Custos</div>
  ${m.ocItens.map(i=>`
  <div class="row sub">
    <span>${i.nome}<span class="note">${i.qtd} un × ${R$(i.preco)}</span></span>
    <span>${R$(i.qtd*i.preco)}</span>
  </div>`).join('')}
  <div class="row subtotal"><span>Subtotal Outros Custos</span><span>${R$(m.custoOC)}</span></div>
</div>`:''}

<div class="section">
  <div class="section-title">Mão de Obra</div>
  <div class="row sub"><span>Custo de Corte</span><span>${R$(cfg.custoCorte)}</span></div>
  <div class="row sub">
    <span>${m.nr} operações × ${m.coef.toFixed(2)} min/op = ${m.tempo.toFixed(1)} min
      <span class="note">× ${R$(cfg.custoMinuto)}/min</span></span>
    <span>${R$(m.tempo*cfg.custoMinuto)}</span>
  </div>
  <div class="row subtotal"><span>Subtotal Mão de Obra</span><span>${R$(m.custoMOD)}</span></div>
</div>

<div class="row custo-total"><span>CUSTO TOTAL DE PRODUÇÃO</span><span>${R$(m.custoTotal)}</span></div>

<div class="section">
  <div class="section-title">Despesas sobre o Preço de Venda</div>
  <div class="row sub"><span>Impostos</span><span>${pct(cfg.impostos)}</span></div>
  <div class="row sub"><span>Comissão</span><span>${pct(cfg.comissao)}</span></div>
  <div class="row sub"><span>Frete</span><span>${pct(cfg.frete)}</span></div>
  <div class="row sub"><span>Encargos</span><span>${pct(cfg.encargos)}</span></div>
  <div class="row sub"><span>Lucro</span><span>${pct(cfg.lucro)}</span></div>
  <div class="row subtotal"><span>Total Despesas</span><span>${pct(totalDesp)}</span></div>
</div>

<div class="row price-proposto"><span>Preço de Venda Proposto</span><span>${R$(m.precoProp)}</span></div>
<div class="row markup"><span>Mark-Up</span><span>${m.markup.toFixed(2)}×</span></div>
<div class="row price-real">
  <span class="label"><small>Preço de Venda</small>VALOR FINAL</span>
  <span>${R$(m.precoReal)}</span>
</div>
<div class="row lucro-real"><span>Lucro Real</span><span>${pct(m.lucroReal)}</span></div>

<div class="footer">
  <span>Samanta Gomes Fashion Office</span>
  <span>Gerado em ${new Date().toLocaleDateString('pt-BR')}</span>
</div>
<script>setTimeout(()=>window.print(),300)</script>
</body></html>`)
    w.document.close()
  }

  /* ── Relatório geral (todos os modelos) ────────────── */
  const printAllModels=()=>{
    if(reportResults.length===0){toast_('Nenhum modelo/cor selecionado para o relatório',false);return}
    const colecao = rows[0]?.colecao ?? ''
    const w=window.open('','_blank','width=1100,height=900')
    if(!w) return
    w.document.write(`<!DOCTYPE html><html><head>
<meta charset="utf-8">
<title>Relatório de Precificação — ${colecao}</title>
<style>
  *{margin:0;padding:0;box-sizing:border-box}
  body{font-family:Arial,sans-serif;color:#1a1a1a;padding:32px;font-size:11px}
  h1{font-size:18px;margin-bottom:4px}
  p.sub{color:#666;font-size:11px;margin-bottom:16px}
  table{width:100%;border-collapse:collapse}
  th,td{border:1px solid #ddd;padding:6px 8px;text-align:right}
  th{background:#1a1a1a;color:#fff;text-align:center;font-size:10px;text-transform:uppercase;letter-spacing:.5px}
  td.left{text-align:left}
  tr:nth-child(even) td{background:#f7f7f7}
  td.price{font-weight:700;color:#2D6A4F}
  .footer{margin-top:24px;font-size:10px;color:#999;text-align:center}
  @media print{body{padding:16px}}
</style>
</head><body>
<h1>Relatório de Precificação</h1>
<p class="sub">Coleção: ${colecao} &nbsp;·&nbsp; ${reportResults.length} modelo(s) &nbsp;·&nbsp; Gerado em ${new Date().toLocaleDateString('pt-BR')}</p>
<table>
  <thead><tr>
    <th>Código</th><th>Tipo</th><th>Dificuldade</th><th>Custo Tecidos</th><th>Custo Outros</th>
    <th>Custo MOD</th><th>Custo Total</th><th>Preço Proposto</th><th>Mark-up</th><th>Preço de Venda</th><th>Lucro Real</th>
    <th>Qtd. Peças</th><th>Valor Total</th>
  </tr></thead>
  <tbody>
  ${reportResults.map(m=>`
    <tr>
      <td class="left">${m.cod}</td>
      <td class="left">${m.tipo}</td>
      <td>${m.dif==='FACIL'?'Fácil':m.dif==='MEDIO'?'Médio':'Difícil'}</td>
      <td>${R$(m.custoTecido)}</td>
      <td>${R$(m.custoOC)}</td>
      <td>${R$(m.custoMOD)}</td>
      <td>${R$(m.custoTotal)}</td>
      <td>${R$(m.precoProp)}</td>
      <td>${m.markup.toFixed(2)}×</td>
      <td class="price">${R$(m.precoReal)}</td>
      <td>${pct(m.lucroReal)}</td>
      <td>${m.totalPecas}</td>
      <td class="price">${R$(m.valorTotalCliente)}</td>
    </tr>`).join('')}
  </tbody>
  <tfoot>
    <tr style="font-weight:700">
      <td class="left" colspan="11">VALOR TOTAL DO PEDIDO</td>
      <td>${reportResults.reduce((s,m)=>s+m.totalPecas,0)}</td>
      <td class="price">${R$(reportResults.reduce((s,m)=>s+m.valorTotalCliente,0))}</td>
    </tr>
  </tfoot>
</table>
<div class="footer">Samanta Gomes Fashion Office &nbsp;·&nbsp; Gerado em ${new Date().toLocaleDateString('pt-BR')}</div>
<script>setTimeout(()=>window.print(),300)</script>
</body></html>`)
    w.document.close()
  }

  /* ── Matéria-prima para a cliente (só quantidades, nenhum valor) ── */
  const printMateriaPrima=()=>{
    if(reportResults.length===0){toast_('Nenhum modelo/cor selecionado para o relatório',false);return}
    const colecao=rows[0]?.colecao??''
    const unTec=(u:string)=>u==='metro'?'m':'kg'
    const unAv=(u?:string)=>{const x=(u??'').trim().toLowerCase();return !x||x.startsWith('quant')||x.startsWith('unid')||x==='un'||x.startsWith('pe')?'un':x.startsWith('metro')?'m':x}
    const corTecido=(cod:string,variante:string,tecido:string)=>
      rows.find(r=>r.codigo===cod&&(r.variante||'(sem variante)')===variante&&r.tecido===tecido)?.cor||variante

    // Tecidos por cor (soma de todos os modelos)
    type Tec={tecido:string;cor:string;un:string;preco:number;pecas:number;qt:number;valor:number}
    const tecMap=new Map<string,Tec>()
    // Aviamentos (soma de todos os modelos)
    type Av={nome:string;un:string;preco:number;qt:number;valor:number}
    const avMap=new Map<string,Av>()
    reportResults.forEach(m=>{
      m.variantesSel.forEach(v=>m.tecidoItens.forEach(t=>{
        const cor=corTecido(m.cod,v.nome,t.tecido),un=unTec(t.unidade)
        const k=`${t.tecido}|${cor}|${un}|${t.preco}`
        const e=tecMap.get(k)??{tecido:t.tecido,cor,un,preco:t.preco,pecas:0,qt:0,valor:0}
        e.pecas+=v.qtd;e.qt+=t.consumo*v.qtd;e.valor+=t.consumo*t.preco*v.qtd;tecMap.set(k,e)
      }))
      m.ocItens.forEach(i=>{
        const un=unAv(i.unidade),k=`${i.nome}|${un}|${i.preco}`
        const e=avMap.get(k)??{nome:i.nome,un,preco:i.preco,qt:0,valor:0}
        e.qt+=i.qtd*m.totalPecas;e.valor+=i.qtd*i.preco*m.totalPecas;avMap.set(k,e)
      })
    })
    const tecs=[...tecMap.values()].sort((a,b)=>a.tecido.localeCompare(b.tecido)||a.cor.localeCompare(b.cor))
    const avs=[...avMap.values()].sort((a,b)=>a.nome.localeCompare(b.nome))
    const somaTec=tecs.reduce((s,t)=>s+t.valor,0)
    const somaAv=avs.reduce((s,a)=>s+a.valor,0)
    const totalPecas=reportResults.reduce((s,m)=>s+m.totalPecas,0)
    const nCores=new Set(reportResults.flatMap(m=>m.variantesSel.map(v=>v.nome.trim().toLowerCase()))).size

    // tecidos agrupados por tecido, com subtotal quando tem mais de uma cor
    const linhasTec=[...new Set(tecs.map(t=>t.tecido))].map(nome=>{
      const ls=tecs.filter(t=>t.tecido===nome)
      const rowsHtml=ls.map(t=>`<tr><td class="l">${esc(t.tecido)}</td><td class="l">${esc(t.cor)}</td><td>${t.pecas}</td><td>${qtd(t.qt)} ${t.un}</td><td>${brlUnit(t.preco)}/${t.un}</td><td class="b">${brl(t.valor)}</td></tr>`).join('')
      // subtotal por tecido só quando há mais de um tecido (senão repete o subtotal geral)
      if(ls.length<2||tecs.every(t=>t.tecido===nome)) return rowsHtml
      const un=ls[0].un,mesmaUn=ls.every(t=>t.un===un)
      return rowsHtml+`<tr class="sub"><td class="l" colspan="3">Total ${esc(nome)}</td><td>${mesmaUn?`${qtd(ls.reduce((s,t)=>s+t.qt,0))} ${un}`:''}</td><td></td><td>${brl(ls.reduce((s,t)=>s+t.valor,0))}</td></tr>`
    }).join('')

    const resumoModelos=reportResults.map(m=>`<tr>
      <td class="l b">${esc(m.cod)}</td><td class="l">${esc(m.tipo)}</td>
      <td class="l">${m.variantesSel.map(v=>`<span class="cor">${esc(v.nome)} · ${v.qtd}</span>`).join('')}</td>
      <td>${m.totalPecas}</td><td>${brl(m.custoMP)}</td><td class="b">${brl(m.custoMP*m.totalPecas)}</td></tr>`).join('')

    const fichas=reportResults.map(m=>{
      const linhaTec=m.tecidoItens.map(t=>{const un=unTec(t.unidade);return `<tr><td class="l">${esc(t.tecido)}</td><td>${qtd(t.consumo)} ${un}</td><td>${brlUnit(t.preco)}/${un}</td><td>${brl(t.consumo*t.preco)}</td><td>${qtd(t.consumo*m.totalPecas)} ${un}</td><td class="b">${brl(t.consumo*t.preco*m.totalPecas)}</td></tr>`}).join('')
      const linhaAv=m.ocItens.map(i=>{const un=unAv(i.unidade);return `<tr><td class="l">${esc(i.nome)}</td><td>${qtd(i.qtd)} ${un}</td><td>${brlUnit(i.preco)}/${un}</td><td>${brl(i.qtd*i.preco)}</td><td>${qtd(i.qtd*m.totalPecas)} ${un}</td><td class="b">${brl(i.qtd*i.preco*m.totalPecas)}</td></tr>`}).join('')
      const porCor=m.variantesSel.map(v=>`<tr>
        <td class="l b">${esc(v.nome)}</td><td>${v.qtd}</td>
        <td class="l">${m.tecidoItens.map(t=>`${esc(t.tecido)} ${esc(corTecido(m.cod,v.nome,t.tecido))}: <b>${qtd(t.consumo*v.qtd)} ${unTec(t.unidade)}</b>`).join('<br>')}</td>
        <td>${brl(m.custoTecido*v.qtd)}</td><td>${brl(m.custoOC*v.qtd)}</td><td class="b">${brl(m.custoMP*v.qtd)}</td></tr>`).join('')
      return `<div class="modelo">
        <div class="cab"><div><div class="ref">Ref. ${esc(m.cod)}</div><b>${esc(m.tipo)}</b></div>
          <div class="pecas"><b>${m.totalPecas}</b> peças<br>${m.variantesSel.map(v=>`<span class="cor">${esc(v.nome)} · ${v.qtd}</span>`).join('')}</div></div>
        <div class="corpo">
          <div class="rot">Materiais por peça e total do modelo</div>
          <table>
            <thead><tr><th class="l">Material</th><th>Consumo/peça</th><th>Preço unit.</th><th>Valor/peça</th><th>Qtd. total</th><th>Valor total</th></tr></thead>
            <tbody>${m.tecidoItens.length?`<tr class="grupo"><td class="l" colspan="6">Tecidos</td></tr>${linhaTec}`:''}${m.ocItens.length?`<tr class="grupo"><td class="l" colspan="6">Aviamentos</td></tr>${linhaAv}`:''}</tbody>
            <tfoot><tr><td class="l">Matéria-prima</td><td></td><td></td><td>${brl(m.custoMP)}</td><td></td><td>${brl(m.custoMP*m.totalPecas)}</td></tr></tfoot>
          </table>
          <div class="rot">Por cor</div>
          <table>
            <thead><tr><th class="l">Cor</th><th>Peças</th><th class="l">Tecido</th><th>Tecidos</th><th>Aviamentos</th><th>Total</th></tr></thead>
            <tbody>${porCor}</tbody>
          </table>
        </div></div>`
    }).join('')

    const corpo=`
<h2>Resumo por modelo <small>valores de matéria-prima</small></h2>
<table>
  <thead><tr><th class="l">Ref.</th><th class="l">Produto</th><th class="l">Cores · peças</th><th>Peças</th><th>Material/peça</th><th>Total</th></tr></thead>
  <tbody>${resumoModelos}</tbody>
  <tfoot><tr><td class="l" colspan="3">Total do pedido</td><td>${totalPecas}</td><td></td><td>${brl(somaTec+somaAv)}</td></tr></tfoot>
</table>

<h2>Tecidos por cor</h2>
<table>
  <thead><tr><th class="l">Tecido</th><th class="l">Cor</th><th>Peças</th><th>Quantidade</th><th>Preço unit.</th><th>Valor</th></tr></thead>
  <tbody>${linhasTec}</tbody>
  <tfoot><tr><td class="l" colspan="5">Subtotal tecidos</td><td>${brl(somaTec)}</td></tr></tfoot>
</table>

<h2>Aviamentos <small>quantidade total do pedido</small></h2>
<table>
  <thead><tr><th class="l">Aviamento</th><th>Quantidade</th><th>Preço unit.</th><th>Valor</th></tr></thead>
  <tbody>${avs.map(a=>`<tr><td class="l">${esc(a.nome)}</td><td>${qtd(a.qt)} ${a.un}</td><td>${brlUnit(a.preco)}/${a.un}</td><td class="b">${brl(a.valor)}</td></tr>`).join('')}</tbody>
  <tfoot><tr><td class="l" colspan="3">Subtotal aviamentos</td><td>${brl(somaAv)}</td></tr></tfoot>
</table>

<div class="resumo">
  <div><span>Tecidos</span><b>${brl(somaTec)}</b></div>
  <div><span>Aviamentos</span><b>${brl(somaAv)}</b></div>
  <div class="total"><span>Total de matéria-prima</span><span>${brl(somaTec+somaAv)}</span></div>
</div>
<p class="nota">Valores referentes somente à matéria-prima (tecidos e aviamentos). Mão de obra cobrada à parte.</p>

<h2>Detalhamento por modelo</h2>
${fichas}`

    abrirDoc(docCliente({
      titulo:'Matéria-prima',subtitulo:'Consumo e custo de tecidos e aviamentos',
      cliente:clientName,colecao,
      cards:[
        {label:'Modelos',valor:String(reportResults.length)},
        {label:'Cores',valor:String(nCores)},
        {label:'Peças',valor:String(totalPecas)},
        {label:'Tecidos',valor:brl(somaTec)},
        {label:'Aviamentos',valor:brl(somaAv)},
        {label:'Total matéria-prima',valor:brl(somaTec+somaAv),destaque:true},
      ],
      corpo,
    }))
  }

  /* ── Relatório para o cliente (sem custos/dificuldade) ── */
  const propostaDefault=():PropostaInfo=>{
    const d=new Date(),pad=(n:number)=>String(n).padStart(2,'0')
    return{cliente:clientName??'',contato:'',
      numero:`${d.getFullYear()}${pad(d.getMonth()+1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}`,
      validadeDias:15,prazoEntrega:'',condicaoPagamento:'',observacoes:'',ocultarSemQtd:true,
      frete:OPC_FRETE[0],tag:OPC_TAG[0],transfer:OPC_TRANSFER[0]}
  }
  const [prop,setProp]=useState<PropostaInfo>(()=>({...propostaDefault(),...(cfg.proposta??{})}))
  const abrirProposta=(soSalvar=false)=>{
    setModoSalvar(soSalvar)
    if(reportResults.length===0){toast_('Nenhum modelo/cor selecionado para o relatório',false);return}
    // número novo a cada proposta; o resto vem do que ela preencheu da última vez
    if(!ativaId){
      setProp(p=>({...p,cliente:p.cliente||clientName||'',numero:propostaDefault().numero}))
      setNomeSim(`Simulação ${(cfg.propostas?.length??0)+1}`)
    }
    setOpenProposta(true)
  }
  const esc=(t:string)=>t.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/\n/g,'<br>')

  /* ── Proposta comercial para o cliente (sem custos/dificuldade) ── */
  // Fotografa a seleção atual em linhas com os valores do momento
  const montarLinhas=(info:PropostaInfo):LinhaProposta[]=>{
    const r2=(n:number)=>Math.round(n*100)/100
    return reportResults.filter(m=>!info.ocultarSemQtd||m.totalPecas>0).map(m=>({
      cod:m.cod,tipo:m.tipo,cores:m.variantesSel.map(v=>({nome:v.nome,qtd:v.qtd})),
      preco:r2(m.precoReal),qtd:m.totalPecas,total:r2(m.precoReal)*m.totalPecas}))
  }
  const imprimirProposta=(p:PropostaSalva)=>{
    const info=p.info
    const emissao=new Date(p.atualizadaEm)
    const validade=new Date(emissao.getTime()+info.validadeDias*86400000)
    const fmt=(d:Date)=>d.toLocaleDateString('pt-BR')
    const logo=`${window.location.origin}/logo.png`
    const cond=[
      ['Condição de pagamento',info.condicaoPagamento],
      ['Prazo de entrega',info.prazoEntrega],
      ['Validade da proposta',`${info.validadeDias} dias (até ${fmt(validade)})`],
    ].filter(([,v])=>v.trim())
    const resp=[
      ['Frete',info.frete??''],
      ['Tag e prendedor',info.tag??''],
      ['Transfer',info.transfer??''],
    ].filter(([,v])=>v.trim())
    const w=window.open('','_blank','width=1100,height=900')
    if(!w) return
    w.document.write(`<!DOCTYPE html><html><head>
<meta charset="utf-8">
<title>Proposta ${esc(info.numero)} — ${esc(info.cliente||p.colecao)}</title>
<style>
  *{margin:0;padding:0;box-sizing:border-box}
  body{font-family:Arial,Helvetica,sans-serif;color:#1a1a1a;padding:36px 40px;font-size:11px}
  .top{display:flex;justify-content:space-between;align-items:flex-start;border-bottom:2px solid #1a1a1a;padding-bottom:14px}
  .top img{height:54px}
  .empresa{text-align:right;font-size:9.5px;color:#555;line-height:1.5}
  .empresa b{color:#1a1a1a;font-size:10.5px}
  .titulo{display:flex;justify-content:space-between;align-items:flex-end;margin:22px 0 14px}
  h1{font-size:20px;letter-spacing:1px;text-transform:uppercase}
  .num{font-size:10.5px;color:#555;text-align:right;line-height:1.5}
  .num b{color:#1a1a1a}
  .cli{display:grid;grid-template-columns:1fr 1fr;gap:6px 24px;background:#f5f3f0;padding:12px 16px;border-radius:4px;margin-bottom:18px}
  .cli span{display:block;font-size:9px;color:#777;text-transform:uppercase;letter-spacing:.5px}
  .cli b{font-size:12px}
  table{width:100%;border-collapse:collapse}
  th,td{border-bottom:1px solid #e3e3e3;padding:7px 8px;text-align:right;vertical-align:top}
  th{background:#1a1a1a;color:#fff;text-align:center;font-size:9.5px;text-transform:uppercase;letter-spacing:.5px;border:none}
  td.left{text-align:left}
  td.cores{font-size:10px;color:#444;line-height:1.5}
  tr:nth-child(even) td{background:#fafafa}
  tfoot td{font-weight:700;font-size:12px;border-top:2px solid #1a1a1a;border-bottom:none;background:#fff!important}
  .price{font-weight:700}
  .box{margin-top:22px;display:grid;grid-template-columns:1fr 1fr;gap:16px}
  .box h3{font-size:10px;text-transform:uppercase;letter-spacing:.8px;margin-bottom:8px;border-bottom:1px solid #ddd;padding-bottom:4px}
  .box p{line-height:1.6;font-size:10.5px}
  .box p span{color:#777}
  .assin{margin-top:56px;display:grid;grid-template-columns:1fr 1fr;gap:48px;text-align:center;font-size:10px}
  .assin div{border-top:1px solid #1a1a1a;padding-top:6px}
  .footer{margin-top:28px;font-size:9px;color:#999;text-align:center}
  @media print{body{padding:18px 22px}}
</style>
</head><body>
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
  <h1>Proposta Comercial</h1>
  <div class="num">Proposta nº <b>${esc(info.numero)}</b><br>Emitida em ${fmt(emissao)}</div>
</div>
<div class="cli">
  <div><span>Cliente</span><b>${esc(info.cliente||'—')}</b></div>
  <div><span>Coleção</span><b>${esc(p.colecao||'—')}</b></div>
  ${info.contato.trim()?`<div><span>A/C</span><b>${esc(info.contato)}</b></div>`:''}
  <div><span>Resumo</span><b>${p.linhas.length} modelo(s) · ${p.totalPecas} peças</b></div>
</div>
<table>
  <thead><tr>
    <th>Referência</th><th>Produto</th><th>Cores (qtd.)</th><th>Preço unit.</th><th>Qtd.</th><th>Total</th>
  </tr></thead>
  <tbody>
  ${p.linhas.map(m=>`
    <tr>
      <td class="left"><b>${m.cod}</b></td>
      <td class="left">${esc(m.tipo)}</td>
      <td class="left cores">${m.cores.map(v=>`${esc(v.nome)} (${v.qtd})`).join('<br>')}</td>
      <td class="price">${R$(m.preco)}</td>
      <td>${m.qtd}</td>
      <td class="price">${R$(m.total)}</td>
    </tr>`).join('')}
  </tbody>
  <tfoot>
    <tr>
      <td class="left" colspan="4">VALOR TOTAL DO PEDIDO</td>
      <td>${p.totalPecas}</td>
      <td>${R$(p.totalValor)}</td>
    </tr>
  </tfoot>
</table>
<div class="box">
  <div>
    <h3>Condições comerciais</h3>
    ${cond.map(([k,v])=>`<p><span>${k}:</span> ${esc(v)}</p>`).join('')}
  </div>
  <div>
    <h3>Responsabilidades</h3>
    ${resp.map(([k,v])=>`<p><span>${k}:</span> ${esc(v)}</p>`).join('')}
  </div>
</div>
${info.observacoes.trim()?`<div class="box" style="grid-template-columns:1fr"><div><h3>Informações complementares</h3><p>${esc(info.observacoes)}</p></div></div>`:''}
<div class="assin">
  <div>Samanta Gomes Fashion Office</div>
  <div>De acordo — ${esc(info.cliente||'Cliente')}</div>
</div>
<div class="footer">Valores em reais (R$). Proposta nº ${esc(info.numero)} · emitida em ${fmt(emissao)}.</div>
<script>window.onload=()=>setTimeout(()=>window.print(),400)</script>
</body></html>`)
    w.document.close()
  }
  // Salva (nova ou atualiza a ativa) e abre o PDF
  const salvarEGerar=(comoNova:boolean,gerarPdf=true)=>{
    const linhas=montarLinhas(prop)
    if(linhas.length===0){toast_('Nenhum modelo com quantidade para a proposta',false);return}
    const agora=new Date().toISOString()
    const lista=cfg.propostas??[]
    const existente=!comoNova&&ativaId?lista.find(x=>x.id===ativaId):undefined
    const salva:PropostaSalva={
      id:existente?.id??uid(),
      nome:(nomeSim.trim()||existente?.nome||`Simulação ${lista.length+1}`),
      criadaEm:existente?.criadaEm??agora, atualizadaEm:agora,
      exclVar:[...exclVar], info:prop, colecao:rows[0]?.colecao??'',
      linhas, totalPecas:linhas.reduce((s,m)=>s+m.qtd,0), totalValor:linhas.reduce((s,m)=>s+m.total,0),
    }
    setCfg(c=>{
      const l=c.propostas??[]
      return{...c,proposta:prop,
        propostas:existente?l.map(x=>x.id===salva.id?salva:x):[...l,salva]}
    })
    setAtivaId(salva.id)
    setOpenProposta(false)
    toast_(`✓ "${salva.nome}" salva — veja em Propostas salvas`)
    if(gerarPdf) imprimirProposta(salva)
  }
  const carregarProposta=(p:PropostaSalva)=>{
    setExclCod(new Set()); setExclVar(new Set(p.exclVar))
    setProp({...propostaDefault(),...p.info}); setAtivaId(p.id); setNomeSim(p.nome)
    setOpenSalvas(false); setOpenMontar(true)
    toast_(`Editando "${p.nome}" — ajuste modelos/cores e gere a proposta de novo`)
  }
  const excluirProposta=(p:PropostaSalva)=>{
    if(!window.confirm(`Excluir "${p.nome}"? Isso não pode ser desfeito.`)) return
    setCfg(c=>({...c,propostas:(c.propostas??[]).filter(x=>x.id!==p.id)}))
    if(ativaId===p.id){setAtivaId(null);setNomeSim('')}
  }
  const sairDaProposta=()=>{setAtivaId(null);setNomeSim('');setExclVar(new Set());setExclCod(new Set())}
  const propostaAtiva=(cfg.propostas??[]).find(x=>x.id===ativaId)

  const exportPricingExcel=async()=>{
    if(reportResults.length===0){toast_('Nenhum modelo/cor selecionado para o relatório',false);return}
    const ExcelJS=(await import('exceljs')).default
    const colecao = rows[0]?.colecao ?? ''
    const wb=new ExcelJS.Workbook()
    wb.creator='Pré Consumo App'
    const ws=wb.addWorksheet('Precificação')

    ws.columns=[
      {header:'Código',         key:'cod',        width:12},
      {header:'Tipo Peça',      key:'tipo',       width:18},
      {header:'Dificuldade',    key:'dif',        width:12},
      {header:'Custo Tecidos',  key:'custoTecido',width:14},
      {header:'Custo Outros',   key:'custoOC',    width:14},
      {header:'Custo MOD',      key:'custoMOD',   width:14},
      {header:'Custo Total',    key:'custoTotal', width:14},
      {header:'Preço Proposto', key:'precoProp',  width:16},
      {header:'Mark-up',        key:'markup',     width:10},
      {header:'Preço de Venda', key:'precoReal',  width:16},
      {header:'Lucro Real',     key:'lucroReal',  width:12},
      {header:'Qtd. Peças',     key:'totalPecas', width:12},
      {header:'Valor Total',    key:'valorTotalCliente', width:16},
    ]

    const hRow=ws.getRow(1)
    hRow.height=22
    hRow.eachCell(cell=>{
      cell.fill={type:'pattern',pattern:'solid',fgColor:{argb:'FF1A1A1A'}}
      cell.font={name:'Calibri',size:10,bold:true,color:{argb:'FFFFFFFF'}}
      cell.alignment={horizontal:'center',vertical:'middle'}
    })

    reportResults.forEach((m,i)=>{
      const r=ws.addRow({
        cod:m.cod, tipo:m.tipo,
        dif:m.dif==='FACIL'?'Fácil':m.dif==='MEDIO'?'Médio':'Difícil',
        custoTecido:m.custoTecido, custoOC:m.custoOC, custoMOD:m.custoMOD,
        custoTotal:m.custoTotal, precoProp:m.precoProp, markup:m.markup,
        precoReal:m.precoReal, lucroReal:m.lucroReal/100,
        totalPecas:m.totalPecas, valorTotalCliente:m.valorTotalCliente,
      })
      const bg=i%2===0?'FFFFFFFF':'FFF7F7F7'
      r.eachCell((cell,col)=>{
        cell.fill={type:'pattern',pattern:'solid',fgColor:{argb:bg}}
        cell.font={name:'Calibri',size:9}
        cell.alignment={vertical:'middle',horizontal:col<=2?'left':'right'}
        if(col>=4&&col<=8) cell.numFmt='"R$" #,##0.00'
        if(col===9) cell.numFmt='0.00"x"'
        if(col===11) cell.numFmt='0.0%'
        if(col===12) cell.numFmt='#,##0'
        if(col===13) cell.numFmt='"R$" #,##0.00'
      })
    })

    const totalRow=ws.addRow({
      tipo:'VALOR TOTAL DO PEDIDO',
      totalPecas:reportResults.reduce((s,m)=>s+m.totalPecas,0),
      valorTotalCliente:reportResults.reduce((s,m)=>s+m.valorTotalCliente,0),
    })
    totalRow.eachCell((cell,col)=>{
      cell.fill={type:'pattern',pattern:'solid',fgColor:{argb:'FFE0E0E0'}}
      cell.font={name:'Calibri',size:9,bold:true}
      cell.alignment={vertical:'middle',horizontal:col<=2?'left':'right'}
      if(col===12) cell.numFmt='#,##0'
      if(col===13) cell.numFmt='"R$" #,##0.00'
    })

    ws.autoFilter={from:'A1',to:'M1'}
    ws.views=[{state:'frozen',xSplit:0,ySplit:1}]

    const buffer=await wb.xlsx.writeBuffer()
    const blob=new Blob([buffer],{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'})
    const url=URL.createObjectURL(blob)
    const a=document.createElement('a')
    a.href=url
    a.download=`Precificacao_${(colecao||'Colecao').replace(/[^\w\s-]/g,'').trim()}.xlsx`
    a.click()
    URL.revokeObjectURL(url)
  }

  const currentModel = selectedCod
    ? uniqCodigos.find(([c])=>c===selectedCod)
    : null
  const currentResult = currentModel
    ? allResults.find(r=>r.cod===selectedCod)
    : null

  /* ═══════════════════════════════════════════════════════════
     RENDER
  ═══════════════════════════════════════════════════════════ */
  return(
    <div className="flex flex-col gap-4">

      {/* ── Barra de ações ── */}
      <div className="flex flex-wrap items-center gap-3 rounded-xl px-4 py-3"
        style={{background:C.surface2,border:`1px solid ${C.border}`}}>
        <input ref={plmRef} type="file" accept=".xlsx,.xls" className="hidden"
          onChange={e=>{const f=e.target.files?.[0];if(f)handlePlm(f);e.target.value=''}}/>
        <input ref={pdfRef} type="file" accept=".pdf" className="hidden"
          onChange={e=>{const f=e.target.files?.[0];if(f)handlePdf(f);e.target.value=''}}/>
        <button onClick={()=>plmRef.current?.click()}
          className="flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-medium"
          style={{background:C.purple,color:'#fff'}}>
          <Upload size={13}/> Importar PLM (Excel)
        </button>
        <button onClick={()=>pdfRef.current?.click()}
          className="flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-medium"
          style={{background:C.tealBg,color:C.teal,border:`1px solid ${C.teal}`}}>
          <FileText size={13}/> Abrir Ficha Técnica (PDF)
        </button>
        <div style={{width:1,height:24,background:C.border}}/>
        <button onClick={printAllModels}
          className="flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-medium"
          style={{background:C.surface,border:`1px solid ${C.border}`,color:C.muted}}>
          <Printer size={13}/> Relatório Geral (PDF)
        </button>
        <button onClick={exportPricingExcel}
          className="flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-medium"
          style={{background:C.greenBg,border:`1px solid ${C.green}`,color:C.green}}>
          <FileSpreadsheet size={13}/> Relatório Geral (Excel)
        </button>
        <button onClick={printMateriaPrima}
          className="flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-medium"
          style={{background:C.tealBg,border:`1px solid ${C.teal}`,color:C.teal}}>
          <Printer size={13}/> Matéria-prima (PDF)
        </button>
        <button onClick={()=>abrirProposta(false)}
          className="flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-medium"
          style={{background:C.purpleBg,border:`1px solid ${C.purple}`,color:C.purple}}>
          <Printer size={13}/> Proposta para Cliente (PDF)
        </button>
        <button onClick={()=>setOpenSalvas(s=>!s)}
          className="flex items-center gap-2 px-3 py-2 rounded-lg text-sm ml-auto"
          style={{color:C.text,border:`1px solid ${C.border}`,background:openSalvas?C.purpleBg:'transparent'}}>
          {openSalvas?<ChevronUp size={13}/>:<ChevronDown size={13}/>} Propostas salvas ({cfg.propostas?.length??0})
        </button>
        <button onClick={()=>setOpenMontar(s=>!s)}
          className="flex items-center gap-2 px-3 py-2 rounded-lg text-sm font-medium"
          style={{background:openMontar?C.purple:C.purpleBg,border:`1px solid ${C.purple}`,color:openMontar?'#fff':C.purpleLt}}>
          {openMontar?<ChevronUp size={13}/>:<ChevronDown size={13}/>} Escolher modelos e cores
        </button>
        <button onClick={()=>setOpenSettings(s=>!s)}
          className="flex items-center gap-2 px-3 py-2 rounded-lg text-sm"
          style={{color:C.muted,border:`1px solid ${C.border}`}}>
          {openSettings?<ChevronUp size={13}/>:<ChevronDown size={13}/>} Configurações
        </button>
        {propostaAtiva&&<p className="text-xs w-full flex items-center gap-3" style={{color:C.yellow}}>
          ✎ Editando a proposta salva “{propostaAtiva.nome}”
          <button onClick={sairDaProposta} className="underline" style={{color:C.teal}}>Sair (voltar para tudo marcado)</button>
        </p>}
        {selecaoParcial&&<p className="text-xs w-full" style={{color:C.yellow}}>
          Relatórios com seleção: {reportResults.length} de {allResults.length} modelo(s) · {reportResults.reduce((s,r)=>s+r.totalPecas,0)} peças
        </p>}
        {toast&&<p className="text-xs w-full" style={{color:toast.ok?C.teal:C.pink}}>{toast.msg}</p>}
      </div>

      {/* ── Preços de tecido diferentes na planilha nova ── */}
      {difTecidos.length>0&&(
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4" style={{background:'rgba(0,0,0,.6)'}}>
          <div className="rounded-2xl p-6 w-full max-w-2xl flex flex-col gap-4 max-h-[90vh] overflow-y-auto"
            style={{background:C.surface,border:`1px solid ${C.border}`}}>
            <div>
              <h2 className="text-lg font-semibold" style={{color:C.text}}>A planilha tem preços de tecido diferentes</h2>
              <p className="text-xs" style={{color:C.muted}}>Marque os que devem ser trocados pelo valor da planilha. Os desmarcados ficam como estão no app.</p>
            </div>
            <div className="flex flex-col gap-2">
              {difTecidos.map((d,i)=>(
                <label key={d.nome} className="flex items-center gap-3 rounded-lg px-3 py-2 cursor-pointer"
                  style={{background:C.bg,border:`1px solid ${d.aplicar?C.purple:C.border}`}}>
                  <input type="checkbox" checked={d.aplicar} style={{accentColor:C.purple}}
                    onChange={()=>setDifTecidos(l=>l.map((x,j)=>j===i?{...x,aplicar:!x.aplicar}:x))}/>
                  <span className="flex-1 text-sm" style={{color:C.text}}>{d.nome}</span>
                  <span className="text-xs line-through" style={{color:C.muted}}>{R$(d.atual.preco)}/{d.atual.unidade==='metro'?'m':'kg'}</span>
                  <span className="text-xs">→</span>
                  <span className="text-sm font-semibold" style={{color:C.yellow}}>{R$(d.novo.preco)}/{d.novo.unidade==='metro'?'m':'kg'}</span>
                </label>
              ))}
            </div>
            <div className="flex justify-end gap-2">
              <button onClick={()=>{setDifTecidos([]);toast_('Preços do app mantidos.')}} className="px-4 py-2 rounded-lg text-sm"
                style={{color:C.muted,border:`1px solid ${C.border}`}}>Manter todos do app</button>
              <button onClick={aplicarDifTecidos} className="px-4 py-2 rounded-lg text-sm font-semibold"
                style={{background:C.purple,color:'#fff'}}>Atualizar marcados</button>
            </div>
          </div>
        </div>
      )}

      {/* ── Propostas salvas ── */}
      {openSalvas&&(
        <div className="rounded-xl p-4 flex flex-col gap-2"
          style={{background:C.surface2,border:`1px solid ${C.border}`}}>
          {(cfg.propostas??[]).length===0&&
            <p className="text-sm" style={{color:C.muted}}>Nenhuma proposta salva ainda. Toda proposta gerada fica guardada aqui.</p>}
          {[...(cfg.propostas??[])].reverse().map(p=>(
            <div key={p.id} className="flex items-center gap-3 flex-wrap rounded-lg px-3 py-2"
              style={{background:ativaId===p.id?C.purpleBg:C.bg,border:`1px solid ${ativaId===p.id?C.purple:C.border}`}}>
              <div className="flex-1 min-w-[220px]">
                <p className="text-sm font-semibold" style={{color:C.text}}>{p.nome}</p>
                <p className="text-xs" style={{color:C.muted}}>
                  Nº {p.info.numero} · {p.info.cliente||'—'} · {new Date(p.atualizadaEm).toLocaleDateString('pt-BR')} ·{' '}
                  {p.linhas.length} modelo(s) · {p.totalPecas} pç · {R$(p.totalValor)}
                </p>
              </div>
              <button onClick={()=>imprimirProposta(p)} className="text-xs px-3 py-1.5 rounded-lg"
                style={{color:C.text,border:`1px solid ${C.border}`}} title="Abre o PDF exatamente como foi salvo">PDF</button>
              <button onClick={()=>carregarProposta(p)} className="text-xs px-3 py-1.5 rounded-lg"
                style={{color:'#fff',background:C.purple}} title="Carrega a seleção e as condições para editar ou criar outra a partir dela">Abrir / editar</button>
              <button onClick={()=>excluirProposta(p)} className="text-xs px-2 py-1.5 rounded-lg"
                style={{color:C.pink,border:`1px solid ${C.border}`}}>Excluir</button>
            </div>
          ))}
        </div>
      )}

      {/* ── Dados da proposta comercial ── */}
      {openProposta&&(()=>{
        const semQtd=reportResults.filter(m=>m.totalPecas===0)
        const inp="w-full rounded-lg px-3 py-2 text-sm outline-none"
        const st={background:C.bg,border:`1px solid ${C.border}`,color:C.text}
        const lab="text-xs uppercase tracking-wide mb-1 block"
        return(
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4" style={{background:'rgba(0,0,0,.6)'}}
          onClick={()=>setOpenProposta(false)}>
          <div className="rounded-2xl p-6 w-full max-w-2xl flex flex-col gap-4 max-h-[90vh] overflow-y-auto"
            style={{background:C.surface,border:`1px solid ${C.border}`}} onClick={e=>e.stopPropagation()}>
            <div>
              <h2 className="text-lg font-semibold" style={{color:C.text}}>{modoSalvar?'Salvar simulação':'Proposta para Cliente'}</h2>
              <p className="text-xs" style={{color:C.muted}}>Preencha o que deve sair no PDF. Fica salvo para a próxima proposta.</p>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <label className="col-span-2"><span className={lab} style={{color:C.muted}}>Nome desta simulação (só pra você)</span>
                <input className={inp} style={st} value={nomeSim} placeholder="Ex.: Simulação 2 — só cores escuras"
                  onChange={e=>setNomeSim(e.target.value)}/></label>
              <label><span className={lab} style={{color:C.muted}}>Cliente</span>
                <input className={inp} style={st} value={prop.cliente} onChange={e=>setProp(p=>({...p,cliente:e.target.value}))}/></label>
              <label><span className={lab} style={{color:C.muted}}>A/C (contato)</span>
                <input className={inp} style={st} value={prop.contato} placeholder="Opcional" onChange={e=>setProp(p=>({...p,contato:e.target.value}))}/></label>
              <label><span className={lab} style={{color:C.muted}}>Nº da proposta</span>
                <input className={inp} style={st} value={prop.numero} onChange={e=>setProp(p=>({...p,numero:e.target.value}))}/></label>
              <label><span className={lab} style={{color:C.muted}}>Validade (dias)</span>
                <input type="number" min={1} className={inp} style={st} value={prop.validadeDias}
                  onChange={e=>setProp(p=>({...p,validadeDias:Math.max(1,Number(e.target.value)||1)}))}/></label>
              <label className="col-span-2"><span className={lab} style={{color:C.muted}}>Prazo de entrega</span>
                <input className={inp} style={st} value={prop.prazoEntrega} placeholder="Ex.: 45 dias após aprovação e pagamento do sinal"
                  onChange={e=>setProp(p=>({...p,prazoEntrega:e.target.value}))}/></label>
              <label className="col-span-2"><span className={lab} style={{color:C.muted}}>Condição de pagamento</span>
                <input className={inp} style={st} value={prop.condicaoPagamento} placeholder="Ex.: 50% de sinal + 50% na entrega, via PIX"
                  onChange={e=>setProp(p=>({...p,condicaoPagamento:e.target.value}))}/></label>
              <label><span className={lab} style={{color:C.muted}}>Frete</span>
                <select className={inp} style={st} value={prop.frete??OPC_FRETE[0]}
                  onChange={e=>setProp(p=>({...p,frete:e.target.value}))}>
                  {OPC_FRETE.map(o=><option key={o}>{o}</option>)}</select></label>
              <label><span className={lab} style={{color:C.muted}}>Transfer</span>
                <select className={inp} style={st} value={prop.transfer??OPC_TRANSFER[0]}
                  onChange={e=>setProp(p=>({...p,transfer:e.target.value}))}>
                  {OPC_TRANSFER.map(o=><option key={o}>{o}</option>)}</select></label>
              <label className="col-span-2"><span className={lab} style={{color:C.muted}}>Tag e prendedor de tag</span>
                <select className={inp} style={st} value={prop.tag??OPC_TAG[0]}
                  onChange={e=>setProp(p=>({...p,tag:e.target.value}))}>
                  {OPC_TAG.map(o=><option key={o}>{o}</option>)}</select></label>
              <label className="col-span-2"><span className={lab} style={{color:C.muted}}>Informações complementares</span>
                <textarea rows={4} className={inp} style={st} value={prop.observacoes}
                  placeholder="Ex.: Grade P ao GG. Embalagem individual. Aprovação da peça-piloto antes do corte."
                  onChange={e=>setProp(p=>({...p,observacoes:e.target.value}))}/></label>
            </div>
            {semQtd.length>0&&(
              <label className="flex items-start gap-2 text-sm rounded-lg p-3 cursor-pointer"
                style={{background:C.bg,border:`1px solid ${C.yellow}`,color:C.text}}>
                <input type="checkbox" className="mt-1" checked={prop.ocultarSemQtd} style={{accentColor:C.purple}}
                  onChange={e=>setProp(p=>({...p,ocultarSemQtd:e.target.checked}))}/>
                <span>Deixar de fora os modelos <b>sem quantidade</b> ({semQtd.map(m=>m.cod).join(', ')}).
                  <span className="block text-xs" style={{color:C.muted}}>Para incluir, preencha a quantidade a cortar na aba Dados.</span></span>
              </label>
            )}
            <div className="flex justify-end gap-2">
              <button onClick={()=>setOpenProposta(false)} className="px-4 py-2 rounded-lg text-sm"
                style={{color:C.muted,border:`1px solid ${C.border}`}}>Cancelar</button>
              {propostaAtiva&&(
                <button onClick={()=>salvarEGerar(true,!modoSalvar)} className="px-4 py-2 rounded-lg text-sm"
                  style={{color:C.text,border:`1px solid ${C.purple}`}}>
                  {modoSalvar?'Salvar como nova simulação':'Salvar como nova + PDF'}</button>
              )}
              <button onClick={()=>salvarEGerar(false,!modoSalvar)} className="px-4 py-2 rounded-lg text-sm font-semibold"
                style={{background:C.purple,color:'#fff'}}>
                {modoSalvar
                  ?(propostaAtiva?`Salvar alterações em "${propostaAtiva.nome}"`:'💾 Salvar simulação')
                  :(propostaAtiva?`Atualizar "${propostaAtiva.nome}" + PDF`:'Salvar e gerar PDF')}</button>
            </div>
          </div>
        </div>
        )
      })()}

      {/* ── Escolher modelos e cores do relatório (tabela única) ── */}
      {openMontar&&(
        <div className="rounded-xl p-4 flex flex-col gap-3"
          style={{background:C.surface2,border:`1px solid ${C.border}`}}>
          <div className="flex items-center gap-3 flex-wrap">
            <p className="text-sm" style={{color:C.text}}>
              Desmarque o que <b>não</b> vai no relatório. Clique no nome da cor para tirar/voltar a coluna inteira.
            </p>
            <button onClick={()=>{setExclCod(new Set());setExclVar(new Set())}}
              className="text-xs underline" style={{color:C.teal}}>Marcar tudo</button>
            <button onClick={()=>{setExclCod(new Set());setExclVar(new Set(allResults.flatMap(r=>r.variantes.map(v=>`${r.cod}::${v.nome}`))))}}
              className="text-xs underline" style={{color:C.pink}}>Desmarcar tudo</button>
          </div>
          <div className="overflow-x-auto">
            <table className="text-sm" style={{borderCollapse:'collapse'}}>
              <thead>
                <tr>
                  <th className="text-left px-3 py-2 text-xs uppercase" style={{color:C.muted,borderBottom:`1px solid ${C.border}`}}>Modelo</th>
                  {coresColecao.map(c=>{
                    const ks=allResults.flatMap(r=>r.variantes.filter(v=>normCor(v.nome)===c.key).map(v=>`${r.cod}::${v.nome}`))
                    const on=ks.some(k=>!exclVar.has(k))
                    return(
                      <th key={c.key} onClick={()=>toggleCorColuna(c.key)}
                        className="px-2 py-2 text-xs cursor-pointer whitespace-nowrap"
                        title="Clique para tirar/voltar esta cor em todos os modelos"
                        style={{color:on?C.text:C.muted,borderBottom:`1px solid ${C.border}`,
                          textDecoration:on?'none':'line-through'}}>
                        {c.nome}
                      </th>
                    )
                  })}
                </tr>
              </thead>
              <tbody>
                {allResults.map(r=>{
                  const ks=r.variantes.map(v=>`${r.cod}::${v.nome}`)
                  const rowOn=ks.some(k=>!exclVar.has(k))
                  return(
                    <tr key={r.cod} style={{borderBottom:`1px solid ${C.border}`}}>
                      <td className="px-3 py-1.5 whitespace-nowrap">
                        <label className="flex items-center gap-2 cursor-pointer">
                          <input type="checkbox" checked={rowOn} style={{accentColor:C.purple}}
                            onChange={()=>setExclVar(s=>{const n=new Set(s);ks.forEach(k=>rowOn?n.add(k):n.delete(k));return n})}/>
                          <span className="font-mono text-xs" style={{color:C.muted}}>{r.cod}</span>
                          <span style={{color:rowOn?C.text:C.muted}}>{r.tipo}</span>
                        </label>
                      </td>
                      {coresColecao.map(c=>{
                        const v=r.variantes.find(x=>normCor(x.nome)===c.key)
                        if(!v) return <td key={c.key} className="text-center" style={{color:C.border}}>—</td>
                        const k=`${r.cod}::${v.nome}`
                        const on=!exclVar.has(k)
                        return(
                          <td key={c.key} className="text-center px-2 py-1.5">
                            <label className="flex flex-col items-center cursor-pointer">
                              <input type="checkbox" checked={on} style={{accentColor:C.purple}}
                                onChange={()=>setExclVar(s=>toggleSet(s,k))}/>
                              <span className="text-[10px]" style={{color:on?C.muted:C.border}}>{v.qtd}</span>
                            </label>
                          </td>
                        )
                      })}
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
          <div className="flex items-center gap-3 flex-wrap">
          <button onClick={()=>abrirProposta(true)} className="px-4 py-2 rounded-lg text-sm font-semibold"
            style={{background:C.purple,color:'#fff'}}>
            💾 {propostaAtiva?`Salvar alterações em "${propostaAtiva.nome}"`:'Salvar simulação'}</button>
          <p className="text-xs" style={{color:C.yellow}}>
            Vai no relatório: {reportResults.length} modelo(s) · {reportResults.reduce((s,r)=>s+r.totalPecas,0)} peças ·{' '}
            {R$(reportResults.reduce((s,r)=>s+r.valorTotalCliente,0))}
          </p>
          </div>
        </div>
      )}

      {/* ── Configurações (colapsível) ── */}
      {openSettings&&(
        <div className="rounded-xl p-4 flex flex-col gap-4"
          style={{background:C.surface2,border:`1px solid ${C.border}`}}>

          {/* Parâmetros globais */}
          <div className="flex flex-wrap gap-4 items-end">
            {[
              {lb:'Custo Corte (R$/peça)',k:'custoCorte' as const,c:C.purpleLt,bg:C.purpleBg,step:0.5},
              {lb:'Custo Minuto (R$/min)', k:'custoMinuto' as const,c:C.teal,bg:C.tealBg,step:0.01},
            ].map(({lb,k,c,bg,step})=>(
              <div key={k} className="flex flex-col gap-1">
                <label className="text-xs uppercase tracking-wide" style={{color:C.muted}}>{lb}</label>
                <NInput v={cfg[k] as number} set={v=>setG(k,v)} step={step} color={c} bg={bg}/>
              </div>
            ))}
            <div style={{width:1,height:36,background:C.border}}/>
            {[
              {lb:'Impostos %',k:'impostos' as const,c:C.pink,bg:C.pinkBg},
              {lb:'Comissão %',k:'comissao' as const,c:C.yellow,bg:'#1C1A0E'},
              {lb:'Frete %',   k:'frete'    as const,c:C.teal,bg:C.tealBg},
              {lb:'Encargos %',k:'encargos' as const,c:C.purpleLt,bg:C.purpleBg},
              {lb:'Lucro %',   k:'lucro'    as const,c:C.green,bg:C.greenBg},
            ].map(({lb,k,c,bg})=>(
              <div key={k} className="flex flex-col gap-1">
                <label className="text-xs uppercase tracking-wide" style={{color:C.muted}}>{lb}</label>
                <NInput v={cfg[k] as number} set={v=>setG(k,v)} step={0.5} color={c} bg={bg} w="w-16"/>
              </div>
            ))}
            <div className="flex flex-col gap-1">
              <label className="text-xs uppercase tracking-wide" style={{color:C.muted}}>Total</label>
              <div className="w-16 rounded px-2 py-1 text-sm font-bold text-right"
                style={{background:C.bg,border:`1px solid ${C.border}`,
                  color:totalDesp>=100?C.pink:C.text}}>
                {totalDesp.toFixed(1)}%
              </div>
            </div>
          </div>

          {/* Coeficientes de mão de obra (min/op) por tipo de peça */}
          <div>
            <p className="text-xs uppercase tracking-wide mb-2" style={{color:C.muted}}>
              Coeficiente de Mão de Obra (min/op) por Tipo de Peça
            </p>
            <div className="flex flex-col gap-2">
              {uniqPecas.map(tipo=>{
                const up=tipo.toUpperCase()
                const semCoef=tipoSemCoef(tipo)
                const atual=cfg.base[up]??{facil:0,medio:0,dificil:0}
                const setCoef=(campo:keyof BaseCoef,v:number)=>
                  setCfg(p=>({...p,base:{...p.base,[up]:{...atual,[campo]:v}}}))
                return(
                  <div key={tipo} className="flex items-center gap-3 rounded-lg px-3 py-2 flex-wrap"
                    style={{background:C.bg,border:`1px solid ${semCoef?C.pink:C.border}`}}>
                    <span className="text-sm font-medium w-40" style={{color:C.text}}>{tipo}</span>
                    {semCoef&&
                      <span className="text-xs" style={{color:C.pink}}>
                        sem coeficiente cadastrado — min/op sai 0
                      </span>}
                    {(['facil','medio','dificil'] as const).map(campo=>(
                      <div key={campo} className="flex flex-col gap-0.5">
                        <label className="text-[10px] uppercase tracking-wide" style={{color:C.muted}}>
                          {campo}
                        </label>
                        <NInput v={atual[campo]} set={v=>setCoef(campo,v)} step={0.01} color={C.yellow} bg={C.surface2} w="w-16"/>
                      </div>
                    ))}
                  </div>
                )
              })}
              {uniqPecas.length===0&&
                <p className="text-xs" style={{color:C.muted}}>Importe um PLM pra ver os tipos de peça aqui.</p>}
            </div>
          </div>

          {/* Tecidos */}
          <div>
            <p className="text-xs uppercase tracking-wide mb-2" style={{color:C.muted}}>Preço dos Tecidos</p>
            <div className="flex flex-wrap gap-3">
              {uniqTecidos.map(t=>{
                const tc=cfg.tecidos[t]??{preco:0,unidade:'kg',gramatura:200}
                const pkg=precoPorKg[t]??0
                return(
                  <div key={t} className="flex items-center gap-2 rounded-lg px-3 py-2"
                    style={{background:C.bg,border:`1px solid ${C.border}`}}>
                    <span className="text-sm font-medium" style={{color:C.text}}>{t}</span>
                    <select value={tc.unidade} onChange={e=>setTec(t,'unidade',e.target.value)}
                      className="rounded px-1.5 py-1 text-xs focus:outline-none cursor-pointer"
                      style={{background:C.surface2,border:`1px solid ${C.border}`,color:C.text}}>
                      <option value="kg">R$/kg</option>
                      <option value="metro">R$/metro</option>
                    </select>
                    <NInput v={tc.preco} set={v=>setTec(t,'preco',v)} step={0.01}
                      color={C.purpleLt} bg={C.purpleBg} w="w-24"/>
                    {pkg>0&&<span className="text-xs font-semibold" style={{color:C.teal}}>= {R$(pkg)}/kg</span>}
                    {tc.unidade==='metro'&&(
                      <div className="flex items-center gap-1">
                        <span className="text-xs" style={{color:C.muted}}>g/m²</span>
                        <NInput v={tc.gramatura} set={v=>setTec(t,'gramatura',v)} step={1}
                          color={C.text} bg={C.surface} w="w-16"/>
                      </div>
                    )}
                  </div>
                )
              })}
            </div>
          </div>
        </div>
      )}

      {/* ═══ ÁREA PRINCIPAL: FICHAS DE CUSTO ═══════════════ */}
      <div className="flex gap-4 items-start">

        {/* Lista de modelos (esquerda) — acompanha a rolagem da página */}
        <div className="flex flex-col gap-1 shrink-0 sticky top-4 overflow-y-auto pr-1"
          style={{width:200,maxHeight:'calc(100vh - 32px)'}}>
          <p className="text-xs uppercase tracking-wide mb-1" style={{color:C.muted}}>Modelos</p>
          {allResults.map(r=>(
            <button key={r.cod} onClick={()=>{
              setSelectedCod(r.cod)
              const el=document.getElementById('ficha-custo')
              if(el&&el.getBoundingClientRect().top<0) el.scrollIntoView({behavior:'smooth',block:'start'})
            }}
              className="flex flex-col items-start px-3 py-2 rounded-lg text-left transition-all"
              style={{
                background:selectedCod===r.cod?C.purpleBg:C.surface,
                border:`1px solid ${selectedCod===r.cod?C.purple:C.border}`,
              }}>
              <span className="font-mono text-xs" style={{color:selectedCod===r.cod?C.purple:C.muted}}>
                {r.cod}
              </span>
              <span className="text-sm font-medium" style={{color:C.text}}>{r.tipo}</span>
              <span className="text-xs font-bold mt-0.5" style={{color:C.green}}>
                {r.precoProp>0?R$(r.precoReal):'—'}
              </span>
            </button>
          ))}
        </div>

        {/* Ficha de custo do modelo selecionado */}
        {currentResult&&currentModel?(()=>{
          const m=currentResult
          const cod=currentResult.cod
          const colecao=currentModel[1][0]?.colecao??''
          return(
            <div id="ficha-custo" className="flex-1 min-w-0 rounded-xl overflow-hidden scroll-mt-4"
              style={{border:`1px solid ${C.border}`}}>

              {/* Header da ficha */}
              <div className="flex items-center justify-between px-5 py-4"
                style={{background:C.surface2,borderBottom:`1px solid ${C.border}`}}>
                <div>
                  <p className="text-xs uppercase tracking-widest mb-0.5" style={{color:C.muted}}>
                    Ficha de Custo
                  </p>
                  <h2 className="text-xl font-bold" style={{color:C.text}}>REF: {cod}</h2>
                  <p className="text-sm mt-0.5" style={{color:C.muted}}>
                    {m.tipo} &nbsp;·&nbsp; Coleção: {colecao} &nbsp;·&nbsp;
                    Dificuldade:{' '}
                    <span style={{color:C.text}}>
                      {m.dif==='FACIL'?'Fácil':m.dif==='MEDIO'?'Médio':'Difícil'}
                    </span>
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  {/* Dificuldade */}
                  <select value={m.dif}
                    onChange={e=>setCfg(p=>({...p,dificuldade:{...p.dificuldade,[findTipoKey(p.dificuldade,m.tipo)??m.tipo]:e.target.value as 'FACIL'|'MEDIO'|'DIFICIL'}}))}
                    className="rounded-lg px-3 py-2 text-sm focus:outline-none cursor-pointer"
                    style={{background:C.bg,border:`1px solid ${C.border}`,color:C.text}}>
                    <option value="FACIL">Fácil</option>
                    <option value="MEDIO">Médio</option>
                    <option value="DIFICIL">Difícil</option>
                  </select>
                  <button onClick={()=>printModel(cod,m,colecao)}
                    className="flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-medium"
                    style={{background:C.surface,border:`1px solid ${C.border}`,color:C.muted}}>
                    <Printer size={14}/> Imprimir / PDF
                  </button>
                </div>
              </div>

              <div>

                {/* ── Matéria Prima ── */}
                <div>
                  <div className="px-5 py-2 text-xs font-bold uppercase tracking-widest"
                    style={{background:C.bg,color:C.muted,borderBottom:`1px solid ${C.border}`}}>
                    Matéria Prima — Tecidos
                  </div>
                  {m.tecidoItens.map(i=>(
                    <Row key={i.tecido} label={i.tecido}
                      sub={`${i.consumo.toFixed(3)} ${i.unidade==='metro'?'m':'kg'} × ${R$(i.preco)}/${i.unidade==='metro'?'m':'kg'}`}
                      value={i.total>0?R$(i.total):'sem preço cadastrado'}
                      accent={i.total>0?C.purpleLt:C.muted}/>
                  ))}
                  <Row label="Subtotal Tecidos" value={R$(m.custoTecido)} bold accent={C.purpleLt}/>
                </div>

                {/* ── Outros Custos (todos os produtos) ── */}
                <div>
                  <div className="px-5 py-2 text-xs font-bold uppercase tracking-widest"
                    style={{background:C.bg,color:C.muted,borderBottom:`1px solid ${C.border}`}}>
                    Outros Custos — Todos os Produtos
                  </div>
                  <datalist id="sug-oc">
                    {SUGESTOES.map(s=><option key={s} value={s}/>)}
                  </datalist>
                  <OutrosCustosList items={cfg.outrosCustosGlobais??[]} onChange={setOCG}/>
                  <Row label="Subtotal (todos os produtos)"
                    value={R$(m.ocItensGlobais.reduce((s,i)=>s+i.qtd*i.preco,0))} accent={C.yellow}/>
                </div>

                {/* ── Outros Custos (específicos do tipo de peça) ── */}
                <div>
                  <div className="px-5 py-2 text-xs font-bold uppercase tracking-widest"
                    style={{background:C.bg,color:C.muted,borderBottom:`1px solid ${C.border}`}}>
                    Outros Custos — {m.tipo}
                  </div>
                  <OutrosCustosList items={m.ocItensTipo} onChange={fn=>setOC(findTipoKey(cfg.outrosCustos,m.tipo)??m.tipo,fn)}/>
                  <Row label="Subtotal Outros Custos" value={R$(m.custoOC)} bold accent={C.yellow}/>
                </div>

                {/* ── Mão de Obra ── */}
                <div>
                  <div className="px-5 py-2 text-xs font-bold uppercase tracking-widest"
                    style={{background:C.bg,color:C.muted,borderBottom:`1px solid ${C.border}`}}>
                    Mão de Obra
                  </div>
                  <Row label="Custo de Corte" value={R$(cfg.custoCorte)} accent={C.teal}/>
                  <div className="flex items-center justify-between py-1.5 px-5"
                    style={{borderBottom:`1px solid ${C.border}`}}>
                    <div className="flex items-center gap-3">
                      <span className="text-sm" style={{color:C.muted}}>Nº Operações</span>
                      <NInput v={cfg.nrOp[cod]??0}
                        set={v=>setCfg(p=>({...p,nrOp:{...p.nrOp,[cod]:v}}))}
                        step={1} color={C.pink} bg={C.pinkBg} w="w-16"/>
                      {m.nr>0&&(
                        <span className="text-xs" style={{color:C.muted}}>
                          × {m.coef.toFixed(2)} min/op = <strong style={{color:C.yellow}}>{m.tempo.toFixed(1)} min</strong>
                          &nbsp;× {R$(cfg.custoMinuto)}/min
                        </span>
                      )}
                      {m.nr>0&&m.coef===0&&(
                        <span className="text-xs font-semibold" style={{color:C.pink}}>
                          ⚠ "{m.tipo}" sem coeficiente cadastrado — abra Configurações ↓ e defina o min/op
                        </span>
                      )}
                    </div>
                    <span className="text-sm font-semibold" style={{color:C.teal}}>
                      {R$(m.tempo*cfg.custoMinuto)}
                    </span>
                  </div>
                  <Row label="Subtotal Mão de Obra" value={R$(m.custoMOD)} bold accent={C.teal}/>
                </div>

                {/* ── Custo Total ── */}
                <div className="px-5 py-4 flex justify-between items-center"
                  style={{background:C.surface2,borderBottom:`1px solid ${C.border}`}}>
                  <span className="text-base font-bold" style={{color:C.text}}>CUSTO TOTAL DE PRODUÇÃO</span>
                  <span className="text-xl font-bold" style={{color:C.text}}>{R$(m.custoTotal)}</span>
                </div>

                {/* ── Despesas ── */}
                <div>
                  <div className="px-5 py-2 text-xs font-bold uppercase tracking-widest"
                    style={{background:C.bg,color:C.muted,borderBottom:`1px solid ${C.border}`}}>
                    Despesas sobre o Preço de Venda
                  </div>
                  <Row label="Impostos"  value={pct(cfg.impostos)}  accent={C.pink}/>
                  <Row label="Comissão"  value={pct(cfg.comissao)}  accent={C.yellow}/>
                  <Row label="Frete"     value={pct(cfg.frete)}     accent={C.teal}/>
                  <Row label="Encargos"  value={pct(cfg.encargos)}  accent={C.purpleLt}/>
                  <Row label="Lucro"     value={pct(cfg.lucro)}     accent={C.green}/>
                  <Row label="Total Despesas" value={pct(totalDesp)} bold
                    accent={totalDesp>=100?C.pink:C.text}/>
                </div>

                {/* ── Resultado ── */}
                <div>
                  <Row label="Preço de Venda Proposto" value={R$(m.precoProp)} bold accent={C.purpleLt}/>
                  <Row label="Mark-Up" value={`${m.markup.toFixed(2)}×`} accent={C.muted}/>

                  {/* Preço Real editável */}
                  <div className="flex items-center justify-between px-5 py-3"
                    style={{background:C.greenBg,borderBottom:`1px solid ${C.border}`}}>
                    <span className="text-base font-bold" style={{color:C.green}}>PREÇO DE VENDA</span>
                    <div className="flex items-center gap-2">
                      <span className="text-sm" style={{color:C.green,opacity:.7}}>R$</span>
                      <input type="number" step={0.01} min={0}
                        value={cfg.precoReal[cod]??m.precoProp.toFixed(2)}
                        onChange={e=>setCfg(p=>({...p,precoReal:{...p.precoReal,[cod]:Number(e.target.value)}}))}
                        onFocus={e=>{if(!cfg.precoReal[cod])setCfg(p=>({...p,precoReal:{...p.precoReal,[cod]:m.precoProp}}));e.target.select()}}
                        className="w-32 rounded-lg px-3 py-1.5 text-xl font-bold text-right focus:outline-none
                          [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none
                          [&::-webkit-inner-spin-button]:appearance-none"
                        style={{background:'rgba(255,255,255,0.1)',border:`1px solid ${C.green}`,color:C.green}}/>
                    </div>
                  </div>
                  <Row label="Lucro Real" value={pct(m.lucroReal)}
                    bold accent={m.lucroReal>0?C.green:C.pink}/>
                </div>
              </div>
            </div>
          )
        })():<div className="flex-1 flex items-center justify-center"
          style={{border:`1px solid ${C.border}`,borderRadius:12,color:C.muted}}>
          Selecione um modelo na lista
        </div>}
      </div>
    </div>
  )
}
