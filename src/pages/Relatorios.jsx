import { useState, useEffect, useLayoutEffect, useCallback, useRef } from 'react'
import { useNavigate } from 'react-router-dom'
import { jsPDF } from 'jspdf'
import { recoverInputFocus } from '../utils/focusRecovery'
import { rotuloArtesao, rotuloNomeFantasia, textoInclui } from '../utils/artesao'
import { formatarCnpj } from '../utils/fiscal'
import RelatorioFiscal from '../components/RelatorioFiscal'
import {
  calcularPeriodoPadraoRelatorio,
  criarRelatoriosPeriodoPadrao,
  normalizarRelatoriosPeriodoPadrao,
} from '../utils/relatoriosPeriodo'
import {
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  Area,
  AreaChart,
} from 'recharts'

const TZ_BRASILIA = 'America/Sao_Paulo'

function formatBRL(val) {
  return new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(val ?? 0)
}

/** Interpreta valor monetário em texto (pt-BR: vírgula decimal, ponto milhar). */
function parseValorAluguel(str) {
  if (str == null || typeof str !== 'string') return 0
  let t = str.trim().replace(/R\$\s?/gi, '').replace(/\s/g, '')
  if (!t) return 0
  if (t.includes(',')) {
    t = t.replace(/\./g, '').replace(',', '.')
  }
  const n = parseFloat(t)
  return Number.isFinite(n) ? n : 0
}

/** Limite da faixa de custo. Vazio ignora o lado; texto inválido invalida a faixa. */
function interpretarLimitePreco(str) {
  if (str == null || typeof str !== 'string') return { status: 'vazio' }
  let t = str.trim().replace(/R\$\s?/gi, '').replace(/\s/g, '')
  if (!t) return { status: 'vazio' }
  if (t.includes(',')) {
    t = t.replace(/\./g, '').replace(',', '.')
  }
  if (!/^\d+(\.\d+)?$/.test(t)) return { status: 'invalido' }
  const n = parseFloat(t)
  if (!Number.isFinite(n)) return { status: 'invalido' }
  return { status: 'ok', valor: n }
}

function centavosPreco(valor) {
  return Math.round(Number(valor ?? 0) * 100)
}

function interpretarFaixaPrecoCusto(minStr, maxStr) {
  const min = interpretarLimitePreco(minStr)
  const max = interpretarLimitePreco(maxStr)
  if (min.status === 'invalido' || max.status === 'invalido') return { status: 'invalido' }
  const minimo = min.status === 'ok' ? min.valor : null
  const maximo = max.status === 'ok' ? max.valor : null
  if (minimo == null && maximo == null) return { status: 'vazio' }
  if (minimo != null && maximo != null && centavosPreco(minimo) > centavosPreco(maximo)) {
    return { status: 'invertida' }
  }
  return { status: 'ok', minimo, maximo }
}

function precoCustoNaFaixa(preco, minimo, maximo) {
  const cents = centavosPreco(preco)
  if (minimo != null && cents < centavosPreco(minimo)) return false
  if (maximo != null && cents > centavosPreco(maximo)) return false
  return true
}

function hojeISO() {
  return new Date().toLocaleDateString('sv-SE', { timeZone: TZ_BRASILIA })
}

function formatarDataCurta(dateStr) {
  if (!dateStr) return ''
  const d = new Date(dateStr + 'T12:00:00')
  return d.toLocaleDateString('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    timeZone: TZ_BRASILIA,
  })
}

function formatarDataParaExibir(dateStr) {
  if (!dateStr) return ''
  const d = new Date(dateStr + 'T12:00:00')
  return d.toLocaleDateString('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    timeZone: TZ_BRASILIA,
  })
}

function textoPeriodoRelatorioPdf(dataInicioStr, dataFimStr) {
  if (dataInicioStr === dataFimStr) {
    return `Data: ${formatarDataParaExibir(dataInicioStr)}`
  }
  return `Período: ${formatarDataParaExibir(dataInicioStr)} a ${formatarDataParaExibir(dataFimStr)}`
}

function formatDataHoraVendaLista(dataStr) {
  if (!dataStr) return '—'
  const d = new Date(dataStr)
  if (Number.isNaN(d.getTime())) return '—'
  return d.toLocaleString('pt-BR', {
    timeZone: TZ_BRASILIA,
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  })
}

function nomeProdutoRelatorio(p) {
  const n = (p?.nome || '').trim()
  const v = (p?.variacao || '').trim()
  return v ? `${n} (${v})` : n
}

function limitarTextoPdf(doc, texto, larguraMax) {
  const original = String(texto || '')
  if (!original) return ''
  if (doc.getTextWidth(original) <= larguraMax) return original
  const sufixo = '...'
  let corte = original
  while (corte.length > 1 && doc.getTextWidth(corte + sufixo) > larguraMax) {
    corte = corte.slice(0, -1)
  }
  return corte + sufixo
}

function montarTextoProdutosWhatsApp(produtos, artesaoNome, dataGeracao, incluirArtesaoNaLinha, incluirValorVenda) {
  const linhas = [
    `*Estoque e custo — ${artesaoNome}*`,
    dataGeracao,
    '',
  ]
  if (!produtos.length) {
    linhas.push('Nenhum produto encontrado.')
    return linhas.join('\n')
  }
  for (const p of produtos) {
    const nome = nomeProdutoRelatorio(p) || 'Sem nome'
    const rotulo = rotuloNomeFantasia(
      p.artesao_nome_fantasia,
      p.artesao_razao_social,
      p.artesao_nome
    )
    const artesao = incluirArtesaoNaLinha && rotulo ? ` — ${rotulo}` : ''
    const venda = incluirValorVenda ? ` · venda ${formatBRL(p.preco_venda)}` : ''
    linhas.push(`${nome}${artesao}`)
    linhas.push(`estoque ${p.estoque ?? 0} · custo ${formatBRL(p.preco_custo)}${venda}`)
    linhas.push('')
  }
  return linhas.join('\n').trimEnd()
}

async function copiarTextoAreaTransferencia(texto) {
  if (window.electronAPI?.copiarTexto) {
    try {
      const ok = await window.electronAPI.copiarTexto(texto)
      if (ok) return true
    } catch {
      /* segue para a área de transferência da página */
    }
  }
  if (navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(texto)
      return true
    } catch {
      /* segue o fallback com seleção de texto */
    }
  }
  const area = document.createElement('textarea')
  area.value = texto
  area.setAttribute('readonly', '')
  area.style.position = 'fixed'
  area.style.top = '0'
  area.style.left = '0'
  area.style.opacity = '0'
  document.body.appendChild(area)
  area.focus()
  area.select()
  area.setSelectionRange(0, area.value.length)
  let ok = false
  try {
    ok = document.execCommand('copy')
  } finally {
    document.body.removeChild(area)
  }
  return ok
}

const TAB_GERAL = 'geral'
const TAB_ARTESAO = 'artesao'
const TAB_LUCRO = 'lucro'
const TAB_MAIS_VENDIDOS = 'mais_vendidos'
const TAB_PRODUTOS = 'produtos'
const TAB_VALOR = 'valor'
const TAB_FISCAL = 'fiscal'

const PREVIEW_TITULOS_PDF = {
  geral: 'Relatório de Vendas — Visão geral',
  lucro: 'Relatório de Lucro',
  mais_vendidos: 'Produtos mais vendidos',
  artesao: 'Vendas e custos por fornecedor',
  produtos: 'Produtos — estoque e custo',
  valor: 'Produtos — valor de custo',
}

const SESSION_RELATORIOS_RESTORE = 'gestordesk_relatorios_restore'

function obterScrollLayoutMain() {
  if (typeof document === 'undefined') return 0
  const el = document.querySelector('.layout-main')
  return el ? el.scrollTop : window.scrollY
}

function restaurarScrollLayoutMain(y) {
  if (typeof y !== 'number') return
  const el = typeof document !== 'undefined' ? document.querySelector('.layout-main') : null
  if (el) el.scrollTop = y
  else window.scrollTo(0, y)
}

function CardMetrica({ label, value, subtext, icon }) {
  return (
    <div className="rel-card">
      {icon && <span className="rel-card-icon">{icon}</span>}
      <div className="rel-card-content">
        <span className="rel-card-value">{value}</span>
        <span className="rel-card-label">{label}</span>
        {subtext && <span className="rel-card-sub">{subtext}</span>}
      </div>
    </div>
  )
}

function GraficoVendasPorDiaRelatorio({ dadosGrafico, gradientId }) {
  return (
    <div className="relatorios-chart">
      <ResponsiveContainer width="100%" height={280}>
        <AreaChart data={dadosGrafico} margin={{ top: 10, right: 10, left: 0, bottom: 0 }}>
          <defs>
            <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#212121" stopOpacity={0.3} />
              <stop offset="100%" stopColor="#212121" stopOpacity={0} />
            </linearGradient>
          </defs>
          <CartesianGrid strokeDasharray="3 3" stroke="#eee" />
          <XAxis dataKey="data" tick={{ fontSize: 12 }} />
          <YAxis tickFormatter={v => `R$${v}`} tick={{ fontSize: 12 }} />
          <Tooltip formatter={val => [formatBRL(val), 'Vendas']} labelFormatter={l => `Data: ${l}`} />
          <Area
            type="monotone"
            dataKey="valor"
            stroke="#212121"
            strokeWidth={2}
            fill={`url(#${gradientId})`}
          />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  )
}

export default function Relatorios() {
  const navigate = useNavigate()
  const hoje = hojeISO()
  const periodoPadraoRef = useRef(criarRelatoriosPeriodoPadrao())
  const ignorarPeriodoPadraoRef = useRef(false)
  const [aba, setAba] = useState(TAB_GERAL)
  const abaRef = useRef(TAB_GERAL)
  abaRef.current = aba
  const [dataInicio, setDataInicio] = useState(() => {
    const periodo = calcularPeriodoPadraoRelatorio(TAB_GERAL, criarRelatoriosPeriodoPadrao(), hojeISO())
    return periodo.dataInicio
  })
  const [dataFim, setDataFim] = useState(hoje)
  const [artesaoId, setArtesaoId] = useState(null)
  const [buscaArtesao, setBuscaArtesao] = useState('')

  const [artesoes, setArtesoes] = useState([])
  const [resumo, setResumo] = useState(null)
  const [vendasPorDia, setVendasPorDia] = useState([])
  const [totalHoje, setTotalHoje] = useState(null)
  const [lucro, setLucro] = useState(null)
  const [maisVendidos, setMaisVendidos] = useState([])
  const [produtosCadastrados, setProdutosCadastrados] = useState(0)
  const [produtosRelatorio, setProdutosRelatorio] = useState([])
  const [filtroCustoMin, setFiltroCustoMin] = useState('')
  const [filtroCustoMax, setFiltroCustoMax] = useState('')
  const [carregando, setCarregando] = useState(false)
  const [previewPdf, setPreviewPdf] = useState(null)
  const [previewGerando, setPreviewGerando] = useState(false)
  const [textoProdutosCopiado, setTextoProdutosCopiado] = useState(false)
  const copiaTextoTimerRef = useRef(null)

  const [modalVendasArtesaoAberto, setModalVendasArtesaoAberto] = useState(false)
  const [vendasArtesaoLista, setVendasArtesaoLista] = useState([])
  const [vendasArtesaoCarregando, setVendasArtesaoCarregando] = useState(false)

  const [aluguelInput, setAluguelInput] = useState('')
  const [dadosLoja, setDadosLoja] = useState(null)
  const [incluirValorVenda, setIncluirValorVenda] = useState(false)
  const [excluirInativos, setExcluirInativos] = useState(false)
  const [incluirValorVendaProdutos, setIncluirValorVendaProdutos] = useState(false)
  const [relatorioCustoVendasArtesao, setRelatorioCustoVendasArtesao] = useState(null)
  const [custoOverrides, setCustoOverrides] = useState({})
  const [quantidadeOverrides, setQuantidadeOverrides] = useState({})
  const [editandoCustoLinha, setEditandoCustoLinha] = useState(null)
  const [custoLinhaInput, setCustoLinhaInput] = useState('')
  const [quantidadeLinhaInput, setQuantidadeLinhaInput] = useState('')

  function rotuloArtesaoSelecionado() {
    if (!artesaoId) return 'Todos os fornecedores'
    const artesao = artesoes.find((item) => item.id === artesaoId)
    return rotuloArtesao(artesao?.nome, artesao?.nome_fantasia, 'Fornecedor')
  }

  function artesaoPassaBusca(artesao) {
    const termo = buscaArtesao.trim().toLowerCase()
    if (!termo || artesao.id === artesaoId) return true
    return textoInclui(termo, artesao.nome, artesao.nome_fantasia)
  }

  function aplicarPeriodoPadraoDaAba(abaId) {
    const { dataInicio: ini, dataFim: fim } = calcularPeriodoPadraoRelatorio(
      abaId,
      periodoPadraoRef.current,
      hoje
    )
    setDataInicio(ini)
    setDataFim(fim)
  }

  function mudarAbaRelatorio(abaId) {
    setAba(abaId)
    aplicarPeriodoPadraoDaAba(abaId)
  }

  useEffect(() => {
    window.electronAPI?.obterConfigFiscal?.().then(setDadosLoja).catch(() => setDadosLoja(null))
  }, [])

  useEffect(() => {
    let cancelled = false
    async function carregarPeriodoPadrao() {
      if (!window.electronAPI?.obterRelatoriosPeriodoPadrao) return
      try {
        const cfg = await window.electronAPI.obterRelatoriosPeriodoPadrao()
        if (cancelled) return
        periodoPadraoRef.current = normalizarRelatoriosPeriodoPadrao(cfg)
        if (!ignorarPeriodoPadraoRef.current) {
          const { dataInicio: ini, dataFim: fim } = calcularPeriodoPadraoRelatorio(
            abaRef.current,
            periodoPadraoRef.current,
            hojeISO()
          )
          setDataInicio(ini)
          setDataFim(fim)
        }
      } catch (err) {
        console.error('[Relatórios] Erro ao carregar período padrão:', err)
      }
    }
    void carregarPeriodoPadrao()
    return () => {
      cancelled = true
    }
  }, [])

  const carregarListaVendasModalArtesao = useCallback(async (inicioPeriodo, fimPeriodo, idArtesao) => {
    if (!window.electronAPI?.listarVendasPorPeriodoEArtesao) return
    setVendasArtesaoCarregando(true)
    setVendasArtesaoLista([])
    try {
      const lista = await window.electronAPI.listarVendasPorPeriodoEArtesao(
        inicioPeriodo,
        fimPeriodo,
        idArtesao
      )
      setVendasArtesaoLista(lista || [])
    } catch (err) {
      console.error('[Relatórios] Erro ao carregar vendas (modal fornecedor):', err)
      alert('Erro ao carregar vendas.')
    } finally {
      setVendasArtesaoCarregando(false)
    }
  }, [])

  useLayoutEffect(() => {
    let raw
    try {
      raw = sessionStorage.getItem(SESSION_RELATORIOS_RESTORE)
    } catch {
      return
    }
    if (!raw) return
    let data
    try {
      data = JSON.parse(raw)
    } catch {
      try {
        sessionStorage.removeItem(SESSION_RELATORIOS_RESTORE)
      } catch {
        void 0
      }
      return
    }
    try {
      sessionStorage.removeItem(SESSION_RELATORIOS_RESTORE)
    } catch {
      void 0
    }
    ignorarPeriodoPadraoRef.current = true
    if (data.aba) setAba(data.aba)
    if (data.dataInicio) setDataInicio(data.dataInicio)
    if (data.dataFim) setDataFim(data.dataFim)
    if ('artesaoId' in data) setArtesaoId(data.artesaoId ?? null)
    if (data.reabrirModalVendas) {
      setModalVendasArtesaoAberto(true)
      void carregarListaVendasModalArtesao(data.dataInicio, data.dataFim, data.artesaoId ?? null)
    }
    const sy = data.scrollY
    if (typeof sy === 'number') {
      requestAnimationFrame(() => restaurarScrollLayoutMain(sy))
    }
  }, [carregarListaVendasModalArtesao])

  async function abrirModalVendasArtesao() {
    if (dataInicio > dataFim) {
      alert('A data início deve ser anterior ou igual à data fim.')
      return
    }
    if (!window.electronAPI?.listarVendasPorPeriodoEArtesao) return
    setModalVendasArtesaoAberto(true)
    await carregarListaVendasModalArtesao(dataInicio, dataFim, artesaoId)
  }

  function fecharModalVendasArtesao() {
    setModalVendasArtesaoAberto(false)
    queueMicrotask(() => recoverInputFocus())
  }

  function localizarVendaNoPdv(vendaId) {
    const payload = {
      aba,
      dataInicio,
      dataFim,
      artesaoId,
      reabrirModalVendas: true,
      scrollY: obterScrollLayoutMain(),
    }
    try {
      sessionStorage.setItem(SESSION_RELATORIOS_RESTORE, JSON.stringify(payload))
    } catch {
      void 0
    }
    navigate('/app/pdv', {
      state: { editarVendaId: vendaId, relatoriosRestore: payload },
    })
  }

  useEffect(() => () => {
    if (copiaTextoTimerRef.current) clearTimeout(copiaTextoTimerRef.current)
  }, [])

  useEffect(() => {
    async function carregarArtesoes() {
      try {
        const lista = await window.electronAPI.listarArtesoes()
        setArtesoes(lista || [])
      } catch (err) {
        console.error('[Relatórios] Erro ao carregar fornecedores:', err)
      }
    }
    carregarArtesoes()
  }, [])

  useEffect(() => {
    if (aba !== TAB_PRODUTOS && aba !== TAB_VALOR && dataInicio > dataFim) {
      if (aba === TAB_ARTESAO) setRelatorioCustoVendasArtesao(null)
      return
    }

    let cancelled = false

    async function carregarDadosDaAba() {
      setCarregando(true)
      const api = window.electronAPI
      if (!api) {
        setCarregando(false)
        return
      }

      const promessasCarregamento = []

      if (aba === TAB_GERAL || aba === TAB_ARTESAO) {
        const filtroArtesao = aba === TAB_ARTESAO ? artesaoId : null
        const opcoes = { excluirInativos: aba === TAB_ARTESAO && excluirInativos }
        promessasCarregamento.push(
          api.obterResumoVendasPeriodo(dataInicio, dataFim, filtroArtesao, opcoes).then(setResumo),
          api.obterVendasPorDia(dataInicio, dataFim, filtroArtesao, opcoes).then(vendasDia => {
            setVendasPorDia(vendasDia || [])
          }),
          api.obterResumoVendasPeriodo(hoje, hoje, filtroArtesao, opcoes).then(setTotalHoje)
        )
        if (aba === TAB_ARTESAO && artesaoId) {
          promessasCarregamento.push(api.contarProdutosPorArtesao(artesaoId, opcoes).then(setProdutosCadastrados))
        } else {
          setProdutosCadastrados(0)
        }
        if (aba === TAB_ARTESAO) {
          promessasCarregamento.push(
            api.obterRelatorioCustoVendasPeriodo(dataInicio, dataFim, artesaoId ?? null, { excluirInativos }).then(rel => {
              if (!cancelled) setRelatorioCustoVendasArtesao(rel || null)
            })
          )
        }
      } else if (aba === TAB_LUCRO) {
        promessasCarregamento.push(api.obterLucroPeriodo(dataInicio, dataFim).then(setLucro))
      } else if (aba === TAB_MAIS_VENDIDOS) {
        promessasCarregamento.push(
          api.listarProdutosMaisVendidosPorPeriodoEArtesao(dataInicio, dataFim, artesaoId || null).then(
            ranking => {
              setMaisVendidos(ranking || [])
            }
          )
        )
      } else if (aba === TAB_PRODUTOS) {
        promessasCarregamento.push(
          api.listarProdutos().then(lista => {
            const todos = (lista || []).filter(p => !excluirInativos || p.ativo !== 0)
            setProdutosRelatorio(
              artesaoId ? todos.filter(p => p.artesao_id === artesaoId) : todos
            )
          })
        )
      } else if (aba === TAB_VALOR) {
        promessasCarregamento.push(
          api.listarProdutos().then(lista => {
            setProdutosRelatorio(lista || [])
          })
        )
      }

      if (aba !== TAB_ARTESAO) {
        setRelatorioCustoVendasArtesao(null)
      }

      try {
        await Promise.all(promessasCarregamento)
      } catch (err) {
        console.error('[Relatórios] Erro ao carregar dados da aba:', err)
        if (aba === TAB_ARTESAO && !cancelled) setRelatorioCustoVendasArtesao(null)
      } finally {
        if (!cancelled) setCarregando(false)
      }
    }

    void carregarDadosDaAba()

    return () => {
      cancelled = true
      setCarregando(false)
    }
  }, [aba, dataInicio, dataFim, artesaoId, hoje, excluirInativos])

  useEffect(() => {
    if (aba !== TAB_ARTESAO) {
      setCustoOverrides({})
      setQuantidadeOverrides({})
      setEditandoCustoLinha(null)
      setCustoLinhaInput('')
      setQuantidadeLinhaInput('')
      return
    }
    setCustoOverrides({})
    setQuantidadeOverrides({})
    setEditandoCustoLinha(null)
    setCustoLinhaInput('')
    setQuantidadeLinhaInput('')
  }, [aba, dataInicio, dataFim, artesaoId])

  const dadosGrafico = vendasPorDia.map(d => ({
    data: formatarDataCurta(d.data),
    valor: d.valor_total ?? 0,
  }))

  const aluguelPreenchido = aluguelInput.trim() !== ''
  const valorAluguel = parseValorAluguel(aluguelInput)
  const produtosCustoRelOriginal = relatorioCustoVendasArtesao?.produtos ?? []

  function chaveCustoProdutoRelatorio(produtoRelatorio) {
    const custoBase = Number(produtoRelatorio?.preco_custo ?? 0).toFixed(2)
    return `${produtoRelatorio?.id ?? 'sem-id'}::${custoBase}`
  }

  const produtosCustoRel = produtosCustoRelOriginal.map(produto => {
    const chave = chaveCustoProdutoRelatorio(produto)
    const custoOriginal = Number(produto.preco_custo ?? 0)
    const qtdOriginal = Number(produto.total_vendido ?? 0)
    const custoOverride = custoOverrides[chave]
    const quantidadeOverride = quantidadeOverrides[chave]
    const custoAplicado =
      typeof custoOverride === 'number' && Number.isFinite(custoOverride) ? custoOverride : custoOriginal
    const quantidadeAplicada =
      typeof quantidadeOverride === 'number' && Number.isFinite(quantidadeOverride)
        ? quantidadeOverride
        : qtdOriginal
    const vendaOriginal = Number(produto.total_venda_produto ?? 0)
    const vendaUnitaria = qtdOriginal > 0 ? vendaOriginal / qtdOriginal : 0
    return {
      ...produto,
      custo_ajustado: custoAplicado,
      custo_ajustado_manual: typeof custoOverride === 'number' && Number.isFinite(custoOverride),
      quantidade_ajustada: quantidadeAplicada,
      quantidade_ajustada_manual:
        typeof quantidadeOverride === 'number' && Number.isFinite(quantidadeOverride),
      total_custo_produto: custoAplicado * quantidadeAplicada,
      total_venda_produto: vendaUnitaria * quantidadeAplicada,
      chave_custo_relatorio: chave,
    }
  })

  const totalCustoBaseRel = produtosCustoRel.reduce((acc, item) => acc + Number(item.total_custo_produto ?? 0), 0)
  const totalVendaRel = produtosCustoRel.reduce((acc, item) => acc + Number(item.total_venda_produto ?? 0), 0)
  const mostrarColunaFornecedor = !artesaoId
  const mostrarColunaVariacao = produtosCustoRel.some((p) => String(p.variacao || '').trim())
  const colSpanRotuloCusto =
    4 +
    (mostrarColunaVariacao ? 1 : 0) +
    (mostrarColunaFornecedor ? 1 : 0) +
    (incluirValorVenda ? 1 : 0)
  const totalPagarComAluguel = aluguelPreenchido
    ? totalCustoBaseRel - valorAluguel
    : totalCustoBaseRel

  function iniciarEdicaoCustoLinha(produtoRelatorio) {
    const chave = chaveCustoProdutoRelatorio(produtoRelatorio)
    const custoAtual = custoOverrides[chave] ?? Number(produtoRelatorio.preco_custo ?? 0)
    const qtdAtual = quantidadeOverrides[chave] ?? Number(produtoRelatorio.total_vendido ?? 0)
    setEditandoCustoLinha(chave)
    setCustoLinhaInput(String(custoAtual).replace('.', ','))
    setQuantidadeLinhaInput(String(qtdAtual))
  }

  function cancelarEdicaoCustoLinha() {
    setEditandoCustoLinha(null)
    setCustoLinhaInput('')
    setQuantidadeLinhaInput('')
  }

  function salvarEdicaoCustoLinha(chave) {
    const custo = parseValorAluguel(custoLinhaInput)
    const qtd = Number.parseInt(String(quantidadeLinhaInput).replace(/\D/g, ''), 10) || 0
    if (custo < 0) {
      alert('O custo precisa ser maior ou igual a zero.')
      return
    }
    if (qtd < 0) {
      alert('A quantidade precisa ser maior ou igual a zero.')
      return
    }
    setCustoOverrides(prev => ({ ...prev, [chave]: custo }))
    setQuantidadeOverrides(prev => ({ ...prev, [chave]: qtd }))
    cancelarEdicaoCustoLinha()
  }

  function resetarCustoLinha(chave) {
    if (!confirm('Deseja remover os ajustes manuais desta linha?')) return
    setCustoOverrides(prev => {
      if (!(chave in prev)) return prev
      const next = { ...prev }
      delete next[chave]
      return next
    })
    setQuantidadeOverrides(prev => {
      if (!(chave in prev)) return prev
      const next = { ...prev }
      delete next[chave]
      return next
    })
    if (editandoCustoLinha === chave) cancelarEdicaoCustoLinha()
  }

  function buildRelatorioGeralDoc() {
    const doc = new jsPDF()
    const margin = 20
    let y = 20

    doc.setFontSize(18)
    doc.text('Relatório de Vendas - Visão Geral', margin, y)
    y += 10

    doc.setFontSize(11)
    doc.setTextColor(80, 80, 80)
    doc.text(textoPeriodoRelatorioPdf(dataInicio, dataFim), margin, y)
    y += 15

    doc.setTextColor(0, 0, 0)
    doc.setFont('helvetica', 'bold')
    doc.setFontSize(12)
    doc.text('Resumo do Período', margin, y)
    y += 10

    doc.setFont('helvetica', 'normal')
    doc.setFontSize(11)
    doc.text(`Total em vendas: ${formatBRL(resumo?.totalVendas)}`, margin, y)
    y += 6
    doc.text(`Quantidade de vendas: ${resumo?.qtdVendas ?? 0}`, margin, y)
    y += 6
    doc.text(`Itens vendidos: ${resumo?.qtdItens ?? 0}`, margin, y)
    y += 6
    doc.text(`Ticket médio: ${formatBRL(resumo?.ticketMedio)}`, margin, y)
    y += 10

    doc.setFont('helvetica', 'bold')
    doc.text('Vendas de Hoje', margin, y)
    y += 8
    doc.setFont('helvetica', 'normal')
    doc.text(`Total em vendas hoje: ${formatBRL(totalHoje?.totalVendas)}`, margin, y)
    y += 6
    doc.text(`Quantidade de vendas hoje: ${totalHoje?.qtdVendas ?? 0}`, margin, y)
    y += 12

    doc.setFont('helvetica', 'bold')
    doc.text('Vendas por Dia', margin, y)
    y += 8

    doc.setFont('helvetica', 'bold')
    doc.setFontSize(10)
    doc.text('Data', margin, y)
    doc.text('Total vendido', 80, y)
    y += 6

    doc.setFont('helvetica', 'normal')
    doc.setDrawColor(220, 220, 220)
    doc.line(margin, y - 2, 190, y - 2)
    y += 2

    if (dadosGrafico.length === 0) {
      doc.setFontSize(10)
      doc.text('Nenhuma venda no período.', margin, y)
    } else {
      for (const d of dadosGrafico) {
        if (y > 270) {
          doc.addPage()
          y = 20
        }
        doc.setFontSize(9)
        doc.text(d.data, margin, y)
        doc.text(formatBRL(d.valor), 80, y)
        y += 6
      }
    }

    const filename =
      dataInicio === dataFim
        ? `relatorio-vendas-geral-${dataInicio}.pdf`
        : `relatorio-vendas-geral-${dataInicio}-a-${dataFim}.pdf`
    return { doc, filename }
  }

  async function buildRelatorioLucroDoc() {
    const rel = await window.electronAPI.obterRelatorioCustoVendasPeriodo(dataInicio, dataFim, null)
    const produtos = rel?.produtos ?? []

    const doc = new jsPDF()
    const margin = 20
    let y = 20

    doc.setFontSize(18)
    doc.text('Relatório de Lucro', margin, y)
    y += 10

    doc.setFontSize(11)
    doc.setTextColor(80, 80, 80)
    doc.text(textoPeriodoRelatorioPdf(dataInicio, dataFim), margin, y)
    y += 15

    doc.setTextColor(0, 0, 0)
    doc.setFont('helvetica', 'bold')
    doc.setFontSize(12)
    doc.text('Resumo do Lucro', margin, y)
    y += 10

    doc.setFont('helvetica', 'normal')
    doc.setFontSize(11)
    doc.text(`Lucro no período: ${formatBRL(lucro?.lucro)}`, margin, y)
    y += 6
    doc.text(`Total em vendas: ${formatBRL(lucro?.totalVendas)}`, margin, y)
    y += 6
    doc.text(`Total de custo: ${formatBRL(lucro?.totalCusto)}`, margin, y)
    y += 6
    doc.text(`Itens vendidos: ${lucro?.qtdItens ?? 0}`, margin, y)
    y += 12

    doc.setFont('helvetica', 'bold')
    doc.text('Fórmula utilizada', margin, y)
    y += 8
    doc.setFont('helvetica', 'normal')
    doc.setFontSize(10)
    doc.text(
      'Lucro = (Preço venda - Preço custo) × quantidade, somado para todos os itens vendidos no período.',
      margin,
      y,
      { maxWidth: 170 }
    )
    y += 18

    doc.setFont('helvetica', 'bold')
    doc.setFontSize(12)
    doc.text('Detalhamento por produto', margin, y)
    y += 10

    if (produtos.length === 0) {
      doc.setFont('helvetica', 'normal')
      doc.setFontSize(10)
      doc.text('Nenhum item vendido no período para detalhar.', margin, y)
    } else {
      const col = { produto: 20, custo: 90, venda: 120, lucro: 155 }

      doc.setFont('helvetica', 'bold')
      doc.setFontSize(9)
      doc.text('Produto', col.produto, y)
      doc.text('Custo total', col.custo, y)
      doc.text('Venda total', col.venda, y)
      doc.text('Lucro', col.lucro, y)
      y += 6

      doc.setFont('helvetica', 'normal')
      doc.setDrawColor(220, 220, 220)
      doc.line(margin, y - 2, 190, y - 2)
      y += 2

      for (const p of produtos) {
        if (y > 270) {
          doc.addPage()
          y = 20
        }
        const totalCustoProduto = p.total_custo_produto ?? 0
        const totalVendaProduto = p.total_venda_produto ?? 0
        const lucroProduto = totalVendaProduto - totalCustoProduto

        doc.setFontSize(9)
        const nomeProduto = (p.nome || '').substring(0, 40)
        doc.text(nomeProduto, col.produto, y)
        doc.text(formatBRL(totalCustoProduto), col.custo, y)
        doc.text(formatBRL(totalVendaProduto), col.venda, y)
        doc.text(formatBRL(lucroProduto), col.lucro, y)
        y += 6
      }
    }

    const filename =
      dataInicio === dataFim
        ? `relatorio-lucro-${dataInicio}.pdf`
        : `relatorio-lucro-${dataInicio}-a-${dataFim}.pdf`
    return { doc, filename }
  }

  function buildRelatorioMaisVendidosDoc() {
    const doc = new jsPDF()
    const margin = 20
    let y = 20

    const artesaoNome = rotuloArtesaoSelecionado()

    doc.setFontSize(18)
    doc.text('Relatório de Produtos Mais Vendidos', margin, y)
    y += 10

    doc.setFontSize(11)
    doc.setTextColor(80, 80, 80)
    doc.text(textoPeriodoRelatorioPdf(dataInicio, dataFim), margin, y)
    y += 6
    doc.text(`Filtro de fornecedor: ${artesaoNome}`, margin, y)
    y += 15

    doc.setTextColor(0, 0, 0)
    doc.setFont('helvetica', 'bold')
    doc.setFontSize(12)
    doc.text('Ranking de Produtos', margin, y)
    y += 8

    if (maisVendidos.length === 0) {
      doc.setFont('helvetica', 'normal')
      doc.setFontSize(10)
      doc.text('Nenhuma venda no período para gerar o ranking.', margin, y)
    } else {
      doc.setFont('helvetica', 'bold')
      doc.setFontSize(9)
      const colStart = { pos: 20, produto: 30, variacao: 95, artesao: 120, qtd: 170 }
      doc.text('#', colStart.pos, y)
      doc.text('Produto', colStart.produto, y)
      doc.text('Var.', colStart.variacao, y)
      doc.text('Fornecedor', colStart.artesao, y)
      doc.text('Qtd', colStart.qtd, y)
      y += 6

      doc.setFont('helvetica', 'normal')
      doc.setDrawColor(220, 220, 220)
      doc.line(margin, y - 2, 190, y - 2)
      y += 2

      for (const [idx, item] of maisVendidos.entries()) {
        if (y > 270) {
          doc.addPage()
          y = 20
        }
        doc.setFontSize(9)
        doc.text(String(idx + 1), colStart.pos, y)
        doc.text((item.nome || '').substring(0, 35), colStart.produto, y)
        doc.text(item.variacao || '—', colStart.variacao, y)
        doc.text(
          limitarTextoPdf(doc, rotuloArtesao(item.artesao_nome, item.artesao_nome_fantasia, '—'), 46),
          colStart.artesao,
          y
        )
        doc.text(String(item.total_vendido), colStart.qtd, y)
        y += 6
      }
    }

    const filename =
      dataInicio === dataFim
        ? `relatorio-mais-vendidos-${dataInicio}.pdf`
        : `relatorio-mais-vendidos-${dataInicio}-a-${dataFim}.pdf`
    return { doc, filename }
  }

  function buildRelatorioArtesaoDoc() {
    const produtos = produtosCustoRel
    const totalCusto = totalCustoBaseRel
    const preenchidoAluguel = aluguelInput.trim() !== ''
    const valorAluguelPdf = parseValorAluguel(aluguelInput)
    const totalPagarPdf = preenchidoAluguel ? totalCusto - valorAluguelPdf : totalCusto
    const artesaoNome = rotuloArtesaoSelecionado()

    const doc = new jsPDF()
    const margin = incluirValorVenda ? 12 : 20
    let y = 20

    doc.setFontSize(18)
    doc.text('Relatório de Vendas e Custos', margin, y)
    y += 10

    doc.setFontSize(11)
    doc.setTextColor(80, 80, 80)
    doc.text(textoPeriodoRelatorioPdf(dataInicio, dataFim), margin, y)
    y += 6
    doc.text(
      artesaoId ? `Fornecedor: ${artesaoNome}` : `Filtro: ${artesaoNome}`,
      margin,
      y
    )
    y += 6
    if (excluirInativos) {
      doc.text('Produtos inativos excluídos', margin, y)
      y += 6
    }
    y += 9

    doc.setTextColor(0, 0, 0)

    doc.setFontSize(12)
    doc.setFont('helvetica', 'bold')
    doc.text('Produtos Vendidos', margin, y)
    const custoLogoAposVendidos = margin + doc.getTextWidth('Produtos Vendidos') + 4
    y += 10

    const mostrarVariacao = produtos.some((p) => String(p.variacao || '').trim())
    const colStart = mostrarVariacao
      ? incluirValorVenda
        ? artesaoId
          ? { produto: margin, variacao: 78, custoUnit: 108, qtd: 136, total: 152, venda: 174 }
          : { produto: margin, variacao: 50, artesao: 68, custoUnit: 100, qtd: 124, total: 138, venda: 168 }
        : artesaoId
          ? { produto: margin, variacao: 95, custoUnit: 125, qtd: 155, total: 172 }
          : { produto: margin, variacao: 75, artesao: 95, custoUnit: 125, qtd: 148, total: 165 }
      : (() => {
          const custoUnit = artesaoId ? custoLogoAposVendidos : custoLogoAposVendidos + 28
          const artesao = artesaoId ? undefined : custoLogoAposVendidos
          const qtd = custoUnit + 28
          const total = qtd + 16
          const venda = total + 26
          return { produto: margin, artesao, custoUnit, qtd, total, venda }
        })()
    const fimLinha = (incluirValorVenda ? colStart.venda : colStart.total) + 24
    const colunaRodape = incluirValorVenda ? colStart.venda : colStart.total

    function desenharRodapeTabelaPdf() {
      y += 4
      doc.setDrawColor(180, 180, 180)
      doc.line(margin, y, fimLinha, y)
      y += 8
      doc.setFont('helvetica', 'bold')
      doc.setFontSize(10)
      if (incluirValorVenda) {
        doc.text('Total em vendas:', margin, y)
        doc.text(formatBRL(totalVendaRel), colunaRodape, y)
        y += 7
      }
      if (preenchidoAluguel) {
        doc.text('Subtotal (custo produtos):', margin, y)
        doc.text(formatBRL(totalCusto), colunaRodape, y)
        y += 7
        doc.text('Aluguel (dedução):', margin, y)
        doc.text(formatBRL(-valorAluguelPdf), colunaRodape, y)
        y += 7
        doc.text('Total a pagar ao Fornecedor:', margin, y)
        doc.text(formatBRL(totalPagarPdf), colunaRodape, y)
      } else {
        doc.text('Total a pagar ao Fornecedor:', margin, y)
        doc.text(formatBRL(totalCusto), colunaRodape, y)
      }
    }

    if (produtos.length === 0) {
      doc.setFont('helvetica', 'normal')
      doc.setFontSize(10)
      doc.text('Nenhum produto vendido no período.', margin, y)
      y += 8
      if (preenchidoAluguel) {
        desenharRodapeTabelaPdf()
      }
    } else {
      doc.setFont('helvetica', 'bold')
      doc.setFontSize(incluirValorVenda ? 8 : 9)
      doc.text('Produto', colStart.produto, y)
      if (mostrarVariacao) doc.text('Var.', colStart.variacao, y)
      if (!artesaoId) doc.text('Fornecedor', colStart.artesao, y)
      doc.text('Custo un.', colStart.custoUnit, y)
      doc.text('Qtd', colStart.qtd, y)
      doc.text('Total', colStart.total, y)
      if (incluirValorVenda) doc.text('Valor venda', colStart.venda, y)
      y += 7

      doc.setFont('helvetica', 'normal')
      doc.setDrawColor(220, 220, 220)
      doc.line(margin, y - 2, fimLinha, y - 2)
      y += 2

      for (const p of produtos) {
        if (y > 270) {
          doc.addPage()
          y = 20
        }
        doc.setFontSize(incluirValorVenda ? 8 : 9)
        const limiteNome = (mostrarVariacao ? colStart.variacao : (!artesaoId ? colStart.artesao : colStart.custoUnit)) - colStart.produto - 2
        const nome = limitarTextoPdf(doc, p.nome || '', Math.max(limiteNome, 20))
        doc.text(nome, colStart.produto, y)
        if (mostrarVariacao) {
          doc.text((p.variacao || '—').substring(0, incluirValorVenda ? (artesaoId ? 12 : 8) : (artesaoId ? 14 : 12)), colStart.variacao, y)
        }
        if (!artesaoId) {
          doc.text(
            limitarTextoPdf(doc, rotuloArtesao(p.artesao_nome, p.artesao_nome_fantasia), incluirValorVenda ? 28 : 26),
            colStart.artesao,
            y
          )
        }
        doc.text(formatBRL(p.preco_custo), colStart.custoUnit, y)
        doc.text(String(p.quantidade_ajustada ?? p.total_vendido ?? 0), colStart.qtd, y)
        doc.text(formatBRL(p.total_custo_produto), colStart.total, y)
        if (incluirValorVenda) doc.text(formatBRL(p.total_venda_produto), colStart.venda, y)
        y += 7
      }

      desenharRodapeTabelaPdf()
    }

    if (artesaoId && totalCusto > 0) {
      if (y > 250) {
        doc.addPage()
        y = 20
      }
      y += 14
      doc.setFont('helvetica', 'bold')
      doc.setFontSize(10)
      doc.text('Nota fiscal de acerto', margin, y)
      y += 6
      doc.setFont('helvetica', 'normal')
      doc.setFontSize(9)
      const linhasNota = [
        'CFOP para MEI: usar 5102',
        'CFOP para ARTESANATO GAÚCHO: usar 5101',
        'Escrever no campo Dados Adicionais/Informações Complementares: VENDA DE PARTE DA NOTA FISCAL DE CONSIGNAÇÃO N° (aqui colocar o número da sua nota consignada) DO DIA _/_/___.',
        `Valor da nota: ${formatBRL(totalCusto)}`,
      ]
      if (dadosLoja?.cnpj) {
        linhasNota.push(
          `Destinatário: ${dadosLoja.razao_social || dadosLoja.nome_fantasia || ''} - CNPJ ${formatarCnpj(dadosLoja.cnpj)}`
        )
      }
      const larguraNota = doc.internal.pageSize.getWidth() - margin * 2
      for (const linha of linhasNota) {
        const partes = doc.splitTextToSize(linha, larguraNota)
        doc.text(partes, margin, y, { align: 'justify', maxWidth: larguraNota })
        y += partes.length * 5
      }
    }

    const filename =
      dataInicio === dataFim
        ? `relatorio-vendas-custo-${dataInicio}.pdf`
        : `relatorio-vendas-custo-${dataInicio}-a-${dataFim}.pdf`
    return { doc, filename }
  }

  function buildRelatorioProdutosDoc() {
    const doc = new jsPDF()
    const margin = 20
    let y = 20

    const artesaoNome = rotuloArtesaoSelecionado()

    doc.setFont('helvetica', 'normal')
    doc.setFontSize(18)
    doc.text('Relatório de Produtos — Estoque e custo', margin, y)
    y += 10

    doc.setFontSize(11)
    doc.setTextColor(80, 80, 80)
    doc.text(`Gerado em: ${formatarDataParaExibir(hoje)}`, margin, y)
    y += 6
    doc.text(artesaoId ? `Fornecedor: ${artesaoNome}` : `Filtro: ${artesaoNome}`, margin, y)
    y += 6
    if (excluirInativos) {
      doc.text('Produtos inativos excluídos', margin, y)
      y += 6
    }
    y += 9

    doc.setTextColor(0, 0, 0)
    doc.setFont('helvetica', 'bold')
    doc.setFontSize(12)
    doc.text('Estoque e preço de custo por produto', margin, y)
    y += 8

    if (produtosRelatorio.length === 0) {
      doc.setFont('helvetica', 'normal')
      doc.setFontSize(10)
      doc.text('Nenhum produto encontrado.', margin, y)
    } else {
      doc.setFont('helvetica', 'bold')
      doc.setFontSize(9)
      const folgaEntreColunas = 3
      const col = incluirValorVendaProdutos
        ? { produto: margin, estoque: 100, custo: 128, venda: 168 }
        : {
            produto: margin,
            estoque: 64,
            custo: 64 + doc.getTextWidth('Estoque') + folgaEntreColunas,
          }
      const larguraNome = col.estoque - col.produto - 4
      const fimTabela = incluirValorVendaProdutos
        ? col.venda + doc.getTextWidth('Valor venda')
        : col.custo + doc.getTextWidth('Preço custo')

      doc.text('Produto', col.produto, y)
      doc.text('Estoque', col.estoque, y)
      doc.text('Preço custo', col.custo, y)
      if (incluirValorVendaProdutos) doc.text('Valor venda', col.venda, y)
      y += 6

      doc.setFont('helvetica', 'normal')
      doc.setDrawColor(220, 220, 220)
      doc.line(margin, y - 2, fimTabela, y - 2)
      y += 2

      for (const p of produtosRelatorio) {
        doc.setFont('helvetica', 'normal')
        doc.setFontSize(9)
        doc.setTextColor(0, 0, 0)
        const nome = nomeProdutoRelatorio(p) || ''
        const fantasia = artesaoId
          ? ''
          : rotuloNomeFantasia(
              p.artesao_nome_fantasia,
              p.artesao_razao_social,
              p.artesao_nome,
              ''
            )
        const linhasNome = doc.splitTextToSize(nome, Math.max(larguraNome, 20))
        const linhasFantasia = fantasia
          ? doc.splitTextToSize(fantasia, Math.max(larguraNome, 20))
          : []
        const alturaNome = Math.max(5, linhasNome.length * 4.2)
        const alturaFantasia = linhasFantasia.length * 3.8
        const alturaBloco = Math.max(6, alturaNome + alturaFantasia + 1.5)
        if (y + alturaBloco > 280) {
          doc.addPage()
          y = 20
        }
        doc.text(linhasNome, col.produto, y)
        doc.text(String(p.estoque ?? 0), col.estoque, y)
        doc.text(formatBRL(p.preco_custo), col.custo, y)
        if (incluirValorVendaProdutos) doc.text(formatBRL(p.preco_venda), col.venda, y)
        if (linhasFantasia.length > 0) {
          doc.setFontSize(8)
          doc.setTextColor(90, 90, 90)
          doc.text(linhasFantasia, col.produto, y + alturaNome)
          doc.setTextColor(0, 0, 0)
        }
        y += alturaBloco
      }
    }

    const sufixo = artesaoId ? `-artesao-${artesaoId}` : ''
    const filename = `relatorio-produtos${sufixo}-${hoje}.pdf`
    return { doc, filename }
  }

  const filtroCusto = interpretarFaixaPrecoCusto(filtroCustoMin, filtroCustoMax)
  const produtosValor =
    filtroCusto.status === 'ok'
      ? produtosRelatorio.filter(p => precoCustoNaFaixa(p.preco_custo, filtroCusto.minimo, filtroCusto.maximo))
      : filtroCusto.status === 'vazio'
        ? produtosRelatorio
        : []

  function textoFiltroCustoValor() {
    if (filtroCusto.status === 'invalido') return 'Preço de custo: valor inválido'
    if (filtroCusto.status === 'invertida') return 'Preço de custo: faixa inválida'
    if (filtroCusto.status !== 'ok') return 'Preço de custo: todos'
    const { minimo, maximo } = filtroCusto
    if (minimo != null && maximo != null) return `Preço de custo: ${formatBRL(minimo)} a ${formatBRL(maximo)}`
    if (minimo != null) return `Preço de custo: a partir de ${formatBRL(minimo)}`
    return `Preço de custo: até ${formatBRL(maximo)}`
  }

  function buildRelatorioValorDoc() {
    const doc = new jsPDF()
    const margin = 14
    let y = 20

    doc.setFont('helvetica', 'normal')
    doc.setFontSize(18)
    doc.text('Relatório de Valor — Preço de custo', margin, y)
    y += 10

    doc.setFontSize(11)
    doc.setTextColor(80, 80, 80)
    doc.text(`Gerado em: ${formatarDataParaExibir(hoje)}`, margin, y)
    y += 6
    doc.text(`Filtro: ${textoFiltroCustoValor()}`, margin, y)
    y += 15

    doc.setTextColor(0, 0, 0)
    doc.setFont('helvetica', 'bold')
    doc.setFontSize(12)
    doc.text('Produtos por preço de custo', margin, y)
    y += 8

    if (produtosValor.length === 0) {
      doc.setFont('helvetica', 'normal')
      doc.setFontSize(10)
      doc.text(
        filtroCusto.status === 'invalido'
          ? 'Informe um preço de custo válido.'
          : filtroCusto.status === 'invertida'
            ? 'O valor mínimo precisa ser menor ou igual ao máximo.'
            : 'Nenhum produto encontrado.',
        margin,
        y
      )
    } else {
      const col = { produto: margin, artesao: 78, estoque: 128, custo: 148, venda: 176 }
      doc.setFont('helvetica', 'bold')
      doc.setFontSize(9)
      doc.text('Produto', col.produto, y)
      doc.text('Fornecedor', col.artesao, y)
      doc.text('Estoque', col.estoque, y)
      doc.text('Custo', col.custo, y)
      doc.text('Venda', col.venda, y)
      y += 6

      doc.setFont('helvetica', 'normal')
      doc.setDrawColor(220, 220, 220)
      doc.line(margin, y - 2, 200, y - 2)
      y += 2

      for (const p of produtosValor) {
        if (y > 280) {
          doc.addPage()
          y = 20
        }
        doc.setFontSize(8)
        doc.text(limitarTextoPdf(doc, nomeProdutoRelatorio(p) || 'Sem nome', 60), col.produto, y)
        doc.text(
          limitarTextoPdf(
            doc,
            rotuloNomeFantasia(p.artesao_nome_fantasia, p.artesao_razao_social, p.artesao_nome, '—'),
            46
          ),
          col.artesao,
          y
        )
        doc.text(String(p.estoque ?? 0), col.estoque, y)
        doc.text(formatBRL(p.preco_custo), col.custo, y)
        doc.text(formatBRL(p.preco_venda), col.venda, y)
        y += 6
      }
    }

    const parteArquivo = (n) => Number(n).toFixed(2).replace('.', '-')
    let sufixo = ''
    if (filtroCusto.status === 'ok' && filtroCusto.minimo != null && filtroCusto.maximo != null) {
      sufixo = `-custo-${parteArquivo(filtroCusto.minimo)}-a-${parteArquivo(filtroCusto.maximo)}`
    } else if (filtroCusto.status === 'ok' && filtroCusto.minimo != null) {
      sufixo = `-custo-de-${parteArquivo(filtroCusto.minimo)}`
    } else if (filtroCusto.status === 'ok' && filtroCusto.maximo != null) {
      sufixo = `-custo-ate-${parteArquivo(filtroCusto.maximo)}`
    }
    const filename = `relatorio-valor${sufixo}-${hoje}.pdf`
    return { doc, filename }
  }

  async function copiarTextoProdutosWhatsApp() {
    const artesaoNome = rotuloArtesaoSelecionado()
    const texto = montarTextoProdutosWhatsApp(
      produtosRelatorio,
      artesaoNome,
      formatarDataParaExibir(hoje),
      !artesaoId,
      incluirValorVendaProdutos
    )
    const ok = await copiarTextoAreaTransferencia(texto)
    if (!ok) {
      alert('Não foi possível copiar o texto.')
      return
    }
    setTextoProdutosCopiado(true)
    if (copiaTextoTimerRef.current) clearTimeout(copiaTextoTimerRef.current)
    copiaTextoTimerRef.current = setTimeout(() => setTextoProdutosCopiado(false), 2000)
  }

  const fecharPreviewPdf = useCallback(() => {
    setPreviewPdf(prev => {
      if (prev?.blobUrl) URL.revokeObjectURL(prev.blobUrl)
      return null
    })
    queueMicrotask(() => recoverInputFocus())
  }, [])

  async function gerarEAbrirPreview(tipo) {
    if (tipo !== 'produtos' && tipo !== 'valor' && dataInicio > dataFim) {
      alert('A data início deve ser anterior ou igual à data fim.')
      return
    }
    if (!window.electronAPI) return

    setPreviewGerando(true)
    try {
      let doc
      let filename

      switch (tipo) {
        case 'geral': {
          ;({ doc, filename } = buildRelatorioGeralDoc())
          break
        }
        case 'lucro': {
          ;({ doc, filename } = await buildRelatorioLucroDoc())
          break
        }
        case 'mais_vendidos': {
          ;({ doc, filename } = buildRelatorioMaisVendidosDoc())
          break
        }
        case 'artesao': {
          ;({ doc, filename } = buildRelatorioArtesaoDoc())
          break
        }
        case 'produtos': {
          ;({ doc, filename } = buildRelatorioProdutosDoc())
          break
        }
        case 'valor': {
          ;({ doc, filename } = buildRelatorioValorDoc())
          break
        }
        default:
          return
      }

      const titulo = PREVIEW_TITULOS_PDF[tipo]

      const base64 = doc.output('datauristring').split(',')[1]
      const blob = doc.output('blob')
      const blobUrl = URL.createObjectURL(blob)

      setPreviewPdf(prev => {
        if (prev?.blobUrl) URL.revokeObjectURL(prev.blobUrl)
        return { blobUrl, base64, filename, titulo }
      })
    } catch (err) {
      console.error('[Relatórios] Erro ao gerar preview PDF:', err)
      alert('Erro ao gerar relatório.')
    } finally {
      setPreviewGerando(false)
    }
  }

  async function handleSalvarPreviewPdf() {
    if (!previewPdf || !window.electronAPI) return
    try {
      const result = await window.electronAPI.salvarRelatorioPDF(previewPdf.base64, previewPdf.filename)
      if (result?.canceled) return
      if (!result?.ok) alert('Erro ao salvar PDF.')
      else fecharPreviewPdf()
    } catch (err) {
      console.error('[Relatórios] Erro ao salvar PDF (preview):', err)
      alert('Erro ao salvar PDF.')
    } finally {
      queueMicrotask(() => recoverInputFocus())
    }
  }

  useEffect(() => {
    return () => {
      if (previewPdf?.blobUrl) URL.revokeObjectURL(previewPdf.blobUrl)
    }
  }, [previewPdf?.blobUrl])

  const tabs = [
    { id: TAB_GERAL, label: 'Vendas Geral' },
    { id: TAB_ARTESAO, label: 'Por Fornecedor' },
    { id: TAB_LUCRO, label: 'Lucro' },
    { id: TAB_MAIS_VENDIDOS, label: 'Mais Vendidos' },
    { id: TAB_PRODUTOS, label: 'Produtos' },
    { id: TAB_VALOR, label: 'Valor' },
    { id: TAB_FISCAL, label: 'Fiscal' },
  ]

  return (
    <div className="relatorios">
      <header className="relatorios-header">
        <div>
          <h2 className="dashboard-heading">Relatórios</h2>
          <p className="dashboard-subtitle">Análise completa de vendas, lucros e desempenho</p>
        </div>
      </header>

      <div className="relatorios-tabs">
        {tabs.map(t => (
          <button
            key={t.id}
            type="button"
            className={`relatorios-tab ${aba === t.id ? 'active' : ''}`}
            onClick={() => mudarAbaRelatorio(t.id)}
          >
            {t.label}
          </button>
        ))}
      </div>

      <div className="relatorios-filtros">
        <div className="relatorios-filtros-row">
          {aba !== TAB_PRODUTOS && aba !== TAB_VALOR && (
            <>
              <div className="relatorios-field">
                <label htmlFor="rel-data-inicio">Data Início</label>
                <input
                  id="rel-data-inicio"
                  type="date"
                  value={dataInicio}
                  max={hoje}
                  onChange={e => setDataInicio(e.target.value)}
                />
              </div>
              <div className="relatorios-field">
                <label htmlFor="rel-data-fim">Data Fim</label>
                <input
                  id="rel-data-fim"
                  type="date"
                  value={dataFim}
                  max={hoje}
                  onChange={e => setDataFim(e.target.value)}
                />
              </div>
            </>
          )}
          {(aba === TAB_ARTESAO || aba === TAB_MAIS_VENDIDOS || aba === TAB_PRODUTOS) && (
            <div className="relatorios-field relatorios-field-wide">
              <label htmlFor="rel-busca-artesao">Fornecedor</label>
              <input
                id="rel-busca-artesao"
                type="text"
                placeholder="Buscar por nome ou nome fantasia..."
                value={buscaArtesao}
                onChange={e => setBuscaArtesao(e.target.value)}
              />
              <select
                id="rel-artesao"
                value={artesaoId ?? ''}
                onChange={e => setArtesaoId(e.target.value ? Number(e.target.value) : null)}
              >
                <option value="">Todos os fornecedores</option>
                {artesoes.filter(artesaoPassaBusca).map(a => (
                  <option key={a.id} value={a.id}>
                    {rotuloNomeFantasia(a.nome_fantasia, a.razao_social, a.nome)}
                  </option>
                ))}
              </select>
            </div>
          )}
          {aba === TAB_ARTESAO && (
            <div className="relatorios-field relatorios-field-aluguel">
              <label htmlFor="rel-aluguel">Aluguel</label>
              <input
                id="rel-aluguel"
                type="text"
                inputMode="decimal"
                placeholder="Ex.: 500 ou 500,00"
                value={aluguelInput}
                onChange={e => setAluguelInput(e.target.value)}
                autoComplete="off"
              />
            </div>
          )}
          {aba === TAB_ARTESAO && (
            <div className="relatorios-field relatorios-field-check">
              <label className="relatorios-check-label" htmlFor="rel-incluir-valor-venda">
                <input
                  id="rel-incluir-valor-venda"
                  type="checkbox"
                  checked={incluirValorVenda}
                  onChange={e => setIncluirValorVenda(e.target.checked)}
                />
                Incluir valor de venda
              </label>
            </div>
          )}
          {(aba === TAB_ARTESAO || aba === TAB_PRODUTOS) && (
            <div className="relatorios-field relatorios-field-check">
              <label className="relatorios-check-label" htmlFor="rel-excluir-inativos">
                <input
                  id="rel-excluir-inativos"
                  type="checkbox"
                  checked={excluirInativos}
                  onChange={e => setExcluirInativos(e.target.checked)}
                />
                Excluir produtos inativos
              </label>
            </div>
          )}
          {aba === TAB_GERAL && (
            <div className="relatorios-field relatorios-field-export">
              <label>&nbsp;</label>
              <button
                type="button"
                className="relatorios-btn-exportar"
                onClick={() => gerarEAbrirPreview('geral')}
                disabled={carregando || previewGerando}
              >
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                  <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z" />
                  <circle cx="12" cy="12" r="3" />
                </svg>
                Visualizar PDF
              </button>
            </div>
          )}
          {aba === TAB_LUCRO && (
            <div className="relatorios-field relatorios-field-export">
              <label>&nbsp;</label>
              <button
                type="button"
                className="relatorios-btn-exportar"
                onClick={() => gerarEAbrirPreview('lucro')}
                disabled={carregando || previewGerando}
              >
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                  <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z" />
                  <circle cx="12" cy="12" r="3" />
                </svg>
                Visualizar PDF
              </button>
            </div>
          )}
          {aba === TAB_MAIS_VENDIDOS && (
            <div className="relatorios-field relatorios-field-export">
              <label>&nbsp;</label>
              <button
                type="button"
                className="relatorios-btn-exportar"
                onClick={() => gerarEAbrirPreview('mais_vendidos')}
                disabled={carregando || previewGerando}
              >
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                  <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z" />
                  <circle cx="12" cy="12" r="3" />
                </svg>
                Visualizar PDF
              </button>
            </div>
          )}
          {aba === TAB_ARTESAO && (
            <div className="relatorios-field relatorios-field-export">
              <label>&nbsp;</label>
              <div className="relatorios-field-export-actions">
                <button
                  type="button"
                  className="relatorios-btn-exportar relatorios-btn-exportar-secundario"
                  onClick={abrirModalVendasArtesao}
                  disabled={carregando || previewGerando || vendasArtesaoCarregando}
                >
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                    <circle cx="11" cy="11" r="8" />
                    <line x1="21" y1="21" x2="16.65" y2="16.65" />
                  </svg>
                  Ver vendas
                </button>
                <button
                  type="button"
                  className="relatorios-btn-exportar"
                  onClick={() => gerarEAbrirPreview('artesao')}
                  disabled={carregando || previewGerando}
                >
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                    <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z" />
                    <circle cx="12" cy="12" r="3" />
                  </svg>
                  Visualizar PDF
                </button>
              </div>
            </div>
          )}
          {aba === TAB_PRODUTOS && (
            <div className="relatorios-field relatorios-field-check">
              <label className="relatorios-check-label" htmlFor="rel-incluir-valor-venda-produtos">
                <input
                  id="rel-incluir-valor-venda-produtos"
                  type="checkbox"
                  checked={incluirValorVendaProdutos}
                  onChange={e => setIncluirValorVendaProdutos(e.target.checked)}
                />
                Incluir valor de venda
              </label>
            </div>
          )}
          {aba === TAB_PRODUTOS && (
            <div className="relatorios-field relatorios-field-export">
              <label>&nbsp;</label>
              <div className="relatorios-field-export-actions">
                <button
                  type="button"
                  className="relatorios-btn-exportar relatorios-btn-exportar-secundario"
                  onClick={copiarTextoProdutosWhatsApp}
                  disabled={carregando || previewGerando}
                >
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                    <rect x="9" y="9" width="13" height="13" rx="2" ry="2" />
                    <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" />
                  </svg>
                  {textoProdutosCopiado ? 'Texto copiado' : 'Copiar para WhatsApp'}
                </button>
                <button
                  type="button"
                  className="relatorios-btn-exportar"
                  onClick={() => gerarEAbrirPreview('produtos')}
                  disabled={carregando || previewGerando}
                >
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                    <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z" />
                    <circle cx="12" cy="12" r="3" />
                  </svg>
                  Visualizar PDF
                </button>
              </div>
            </div>
          )}
          {aba === TAB_VALOR && (
            <>
              <div className="relatorios-field relatorios-field-aluguel">
                <label htmlFor="rel-preco-custo-min">Custo mínimo</label>
                <input
                  id="rel-preco-custo-min"
                  type="text"
                  inputMode="decimal"
                  placeholder="Ex.: 10 ou 10,50"
                  value={filtroCustoMin}
                  onChange={e => setFiltroCustoMin(e.target.value)}
                  autoComplete="off"
                />
              </div>
              <div className="relatorios-field relatorios-field-aluguel">
                <label htmlFor="rel-preco-custo-max">Custo máximo</label>
                <input
                  id="rel-preco-custo-max"
                  type="text"
                  inputMode="decimal"
                  placeholder="Ex.: 30 ou 30,00"
                  value={filtroCustoMax}
                  onChange={e => setFiltroCustoMax(e.target.value)}
                  autoComplete="off"
                />
              </div>
              <div className="relatorios-field relatorios-field-export">
                <label>&nbsp;</label>
                <button
                  type="button"
                  className="relatorios-btn-exportar"
                  onClick={() => gerarEAbrirPreview('valor')}
                  disabled={carregando || previewGerando}
                >
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                    <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z" />
                    <circle cx="12" cy="12" r="3" />
                  </svg>
                  Visualizar PDF
                </button>
              </div>
            </>
          )}
        </div>
      </div>

      {carregando && (
        <div className="relatorios-loading">
          <span>Carregando...</span>
        </div>
      )}

      {!carregando && aba === TAB_GERAL && (
        <>
          <div className="relatorios-cards">
            <CardMetrica
              label="Total em Vendas"
              value={formatBRL(resumo?.totalVendas)}
              subtext={`${resumo?.qtdVendas ?? 0} venda(s) no período`}
              icon={
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                  <line x1="12" y1="1" x2="12" y2="23" />
                  <path d="M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6" />
                </svg>
              }
            />
            <CardMetrica
              label="Itens Vendidos"
              value={resumo?.qtdItens ?? 0}
              subtext="unidades no período"
              icon={
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                  <circle cx="9" cy="21" r="1" />
                  <circle cx="20" cy="21" r="1" />
                  <path d="M1 1h4l2.68 13.39a2 2 0 0 0 2 1.61h9.72a2 2 0 0 0 2-1.61L23 6H6" />
                </svg>
              }
            />
            <CardMetrica
              label="Ticket Médio"
              value={formatBRL(resumo?.ticketMedio)}
              subtext="por venda"
              icon={
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                  <polyline points="22 12 18 12 15 21 9 3 6 12 2 12" />
                </svg>
              }
            />
            <CardMetrica
              label="Vendas Hoje"
              value={formatBRL(totalHoje?.totalVendas)}
              subtext={`${totalHoje?.qtdVendas ?? 0} venda(s) hoje`}
            />
          </div>
          <section className="relatorios-grafico">
            <h3>Vendas por Dia</h3>
            {dadosGrafico.length === 0 ? (
              <div className="relatorios-grafico-empty">
                <div className="relatorios-empty-icon">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5">
                    <path d="M3 3v18h18" />
                    <path d="M18 17V9" />
                    <path d="M13 17V5" />
                    <path d="M8 17v-3" />
                  </svg>
                </div>
                <p>Nenhuma venda no período</p>
                <span>O gráfico será exibido quando houver vendas</span>
              </div>
            ) : (
              <GraficoVendasPorDiaRelatorio dadosGrafico={dadosGrafico} gradientId="relGradGeral" />
            )}
          </section>
        </>
      )}

      {!carregando && aba === TAB_ARTESAO && (
        <>
          {artesaoId && (
            <p className="relatorios-fornecedor-cabecalho">
              Fornecedor: <strong>{rotuloArtesaoSelecionado()}</strong>
            </p>
          )}
          <div className="relatorios-cards">
            <CardMetrica
              label="Total em Vendas"
              value={formatBRL(resumo?.totalVendas)}
              subtext={rotuloArtesaoSelecionado()}
              icon={
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                  <line x1="12" y1="1" x2="12" y2="23" />
                  <path d="M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6" />
                </svg>
              }
            />
            <CardMetrica
              label="Itens Vendidos"
              value={resumo?.qtdItens ?? 0}
              subtext="unidades no período"
            />
            <CardMetrica
              label="Ticket Médio"
              value={formatBRL(resumo?.ticketMedio)}
              subtext="por venda"
            />
            {artesaoId && (
              <CardMetrica
                label="Produtos Cadastrados"
                value={produtosCadastrados}
                subtext="deste fornecedor"
              />
            )}
            <CardMetrica
              label="Vendas Hoje"
              value={formatBRL(totalHoje?.totalVendas)}
              subtext={`${totalHoje?.qtdVendas ?? 0} venda(s) hoje`}
            />
          </div>
          <section className="relatorios-grafico">
            <h3>Vendas por Dia</h3>
            {dadosGrafico.length === 0 ? (
              <div className="relatorios-grafico-empty">
                <div className="relatorios-empty-icon">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5">
                    <path d="M3 3v18h18" />
                    <path d="M18 17V9" />
                    <path d="M13 17V5" />
                    <path d="M8 17v-3" />
                  </svg>
                </div>
                <p>Nenhuma venda no período</p>
                <span>O gráfico será exibido quando houver vendas</span>
              </div>
            ) : (
              <GraficoVendasPorDiaRelatorio dadosGrafico={dadosGrafico} gradientId="relGradArtesao" />
            )}
          </section>
          {relatorioCustoVendasArtesao && dataInicio <= dataFim && (
            <section className="relatorios-custo-artesao">
              <h3>Custo a pagar ao fornecedor (produtos vendidos no período)</h3>
              {produtosCustoRel.length === 0 && !aluguelPreenchido ? (
                <div className="relatorios-empty relatorios-custo-artesao-empty">
                  <p>Nenhum produto vendido no período para compor o custo.</p>
                  <span>Informe o aluguel abaixo para deduzir do custo dos produtos vendidos.</span>
                </div>
              ) : produtosCustoRel.length === 0 && aluguelPreenchido ? (
                <div className="relatorios-table-wrapper">
                  <table className="relatorios-table">
                    <thead>
                      <tr>
                        <th>Descrição</th>
                        <th>Valor</th>
                      </tr>
                    </thead>
                    <tbody>
                      <tr>
                        <td>Aluguel (dedução)</td>
                        <td>{formatBRL(-valorAluguel)}</td>
                      </tr>
                    </tbody>
                    <tfoot>
                      <tr className="relatorios-table-total">
                        <td>
                          <strong>Total a pagar</strong>
                        </td>
                        <td>
                          <strong>{formatBRL(totalPagarComAluguel)}</strong>
                        </td>
                      </tr>
                    </tfoot>
                  </table>
                </div>
              ) : (
                <div className="relatorios-table-wrapper">
                  <table className="relatorios-table relatorios-table-custo-fornecedor">
                    <thead>
                      <tr>
                        <th>Produto</th>
                        {mostrarColunaVariacao && <th>Variação</th>}
                        {mostrarColunaFornecedor && <th>Fornecedor</th>}
                        <th>Custo un.</th>
                        <th>Qtd</th>
                        <th>Total</th>
                        {incluirValorVenda && <th>Valor venda</th>}
                        <th>Ação</th>
                      </tr>
                    </thead>
                    <tbody>
                      {produtosCustoRel.map(p => (
                        <tr key={p.chave_custo_relatorio}>
                          <td>{p.nome}</td>
                          {mostrarColunaVariacao && <td>{p.variacao || '—'}</td>}
                          {mostrarColunaFornecedor && (
                            <td>{rotuloArtesao(p.artesao_nome, p.artesao_nome_fantasia, '—')}</td>
                          )}
                          <td>
                            {formatBRL(p.custo_ajustado)}
                            {p.custo_ajustado_manual && (
                              <span className="relatorios-custo-ajustado-tag">ajustado</span>
                            )}
                          </td>
                          <td>
                            {p.quantidade_ajustada}
                            {p.quantidade_ajustada_manual && (
                              <span className="relatorios-custo-ajustado-tag">ajustada</span>
                            )}
                          </td>
                          <td>{formatBRL(p.total_custo_produto)}</td>
                          {incluirValorVenda && <td>{formatBRL(p.total_venda_produto)}</td>}
                          <td className="relatorios-custo-acoes-col">
                            {editandoCustoLinha === p.chave_custo_relatorio ? (
                              <div className="relatorios-custo-acoes-editor">
                                <div className="relatorios-custo-campos">
                                  <label>
                                    Custo
                                    <input
                                      type="text"
                                      inputMode="decimal"
                                      value={custoLinhaInput}
                                      onChange={e => setCustoLinhaInput(e.target.value)}
                                      placeholder="0,00"
                                    />
                                  </label>
                                  <label>
                                    Qtd
                                    <input
                                      type="number"
                                      min={0}
                                      step={1}
                                      value={quantidadeLinhaInput}
                                      onChange={e => setQuantidadeLinhaInput(e.target.value)}
                                      placeholder="0"
                                    />
                                  </label>
                                </div>
                                <button
                                  type="button"
                                  className="relatorios-custo-btn"
                                  onClick={() => salvarEdicaoCustoLinha(p.chave_custo_relatorio)}
                                >
                                  Salvar
                                </button>
                                <button
                                  type="button"
                                  className="relatorios-custo-btn relatorios-custo-btn-cancelar"
                                  onClick={cancelarEdicaoCustoLinha}
                                >
                                  Cancelar
                                </button>
                                {p.custo_ajustado_manual && (
                                  <button
                                    type="button"
                                    className="relatorios-custo-btn relatorios-custo-btn-reset"
                                    onClick={() => resetarCustoLinha(p.chave_custo_relatorio)}
                                  >
                                    Resetar
                                  </button>
                                )}
                              </div>
                            ) : (
                              <div className="relatorios-custo-acoes">
                                <button
                                  type="button"
                                  className="relatorios-custo-btn"
                                  onClick={() => iniciarEdicaoCustoLinha(p)}
                                >
                                  Ajustar custo/qtd
                                </button>
                                {(p.custo_ajustado_manual || p.quantidade_ajustada_manual) && (
                                  <button
                                    type="button"
                                    className="relatorios-custo-btn relatorios-custo-btn-reset"
                                    onClick={() => resetarCustoLinha(p.chave_custo_relatorio)}
                                  >
                                    Resetar
                                  </button>
                                )}
                              </div>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                    <tfoot>
                      {incluirValorVenda && (
                        <tr>
                          <td colSpan={colSpanRotuloCusto}>
                            <strong>Total em vendas</strong>
                          </td>
                          <td>
                            <strong>{formatBRL(totalVendaRel)}</strong>
                          </td>
                        </tr>
                      )}
                      {aluguelPreenchido ? (
                        <>
                          <tr>
                            <td colSpan={colSpanRotuloCusto}>
                              <strong>Subtotal (custo dos produtos)</strong>
                            </td>
                            <td>
                              <strong>{formatBRL(totalCustoBaseRel)}</strong>
                            </td>
                          </tr>
                          <tr>
                            <td colSpan={colSpanRotuloCusto}>Aluguel (dedução)</td>
                            <td>{formatBRL(-valorAluguel)}</td>
                          </tr>
                          <tr className="relatorios-table-total">
                            <td colSpan={colSpanRotuloCusto}>
                              <strong>Total a pagar ao fornecedor</strong>
                            </td>
                            <td>
                              <strong>{formatBRL(totalPagarComAluguel)}</strong>
                            </td>
                          </tr>
                        </>
                      ) : (
                        <tr className="relatorios-table-total">
                          <td colSpan={colSpanRotuloCusto}>
                            <strong>Total a pagar ao fornecedor</strong>
                          </td>
                          <td>
                            <strong>{formatBRL(totalCustoBaseRel)}</strong>
                          </td>
                        </tr>
                      )}
                      {artesaoId && totalCustoBaseRel > 0 && (
                        <tr>
                          <td colSpan={colSpanRotuloCusto}>
                            Nota fiscal de acerto (CFOP 5102 para MEI, 5101 para Artesanato Gaúcho, sem descontar o aluguel)
                          </td>
                          <td>{formatBRL(totalCustoBaseRel)}</td>
                        </tr>
                      )}
                    </tfoot>
                  </table>
                </div>
              )}
            </section>
          )}
        </>
      )}

      {!carregando && aba === TAB_LUCRO && (
        <div className="relatorios-lucro">
          <div className="relatorios-cards relatorios-cards-lucro">
            <CardMetrica
              label="Lucro no Período"
              value={formatBRL(lucro?.lucro)}
              subtext="(Preço venda - Preço custo) × quantidade"
              icon={
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                  <line x1="12" y1="1" x2="12" y2="23" />
                  <path d="M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6" />
                </svg>
              }
            />
            <CardMetrica
              label="Total em Vendas"
              value={formatBRL(lucro?.totalVendas)}
              subtext="Faturamento do período"
            />
            <CardMetrica
              label="Total de Custo"
              value={formatBRL(lucro?.totalCusto)}
              subtext="Custo dos produtos vendidos"
            />
            <CardMetrica
              label="Itens Vendidos"
              value={lucro?.qtdItens ?? 0}
              subtext="unidades no período"
            />
          </div>
          <p className="relatorios-lucro-formula">
            Fórmula: Lucro = (Preço venda - Preço custo) × quantidade, somado para todos os itens vendidos no período.
          </p>
        </div>
      )}

      {!carregando && aba === TAB_MAIS_VENDIDOS && (
        <section className="relatorios-mais-vendidos">
          <h3>Ranking de Produtos</h3>
          {maisVendidos.length === 0 ? (
            <div className="relatorios-empty">
              <div className="relatorios-empty-icon relatorios-empty-icon-box">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5">
                  <path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z" />
                  <polyline points="3.27 6.96 12 12.01 20.73 6.96" />
                  <line x1="12" y1="22.08" x2="12" y2="12" />
                </svg>
              </div>
              <p>Nenhuma venda no período</p>
              <span>Realize vendas para ver o ranking de produtos</span>
            </div>
          ) : (
            <div className="relatorios-table-wrapper">
              <table className="relatorios-table">
                <thead>
                  <tr>
                    <th>#</th>
                    <th>Produto</th>
                    <th>Variação</th>
                    <th>Fornecedor</th>
                    <th>Qtd. Vendida</th>
                  </tr>
                </thead>
                <tbody>
                  {maisVendidos.map((item, idx) => (
                    <tr key={item.id}>
                      <td>{idx + 1}</td>
                      <td>{item.nome}</td>
                      <td>{item.variacao || '—'}</td>
                      <td>{rotuloArtesao(item.artesao_nome, item.artesao_nome_fantasia, '—')}</td>
                      <td>{item.total_vendido}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      {!carregando && aba === TAB_PRODUTOS && (
        <section className="relatorios-mais-vendidos">
          {artesaoId && (
            <p className="relatorios-fornecedor-cabecalho">
              Fornecedor: <strong>{rotuloArtesaoSelecionado()}</strong>
            </p>
          )}
          <h3>Produtos — estoque e preço de custo</h3>
          {produtosRelatorio.length === 0 ? (
            <div className="relatorios-empty">
              <div className="relatorios-empty-icon relatorios-empty-icon-box">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5">
                  <path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z" />
                  <polyline points="3.27 6.96 12 12.01 20.73 6.96" />
                  <line x1="12" y1="22.08" x2="12" y2="12" />
                </svg>
              </div>
              <p>Nenhum produto encontrado</p>
              <span>
                {artesaoId
                  ? 'Não há produtos cadastrados para o fornecedor selecionado.'
                  : 'Cadastre produtos para visualizar o relatório.'}
              </span>
            </div>
          ) : (
            <div className="relatorios-table-wrapper">
              <table className="relatorios-table relatorios-table-produtos-custo">
                <thead>
                  <tr>
                    <th>Produto</th>
                    {mostrarColunaFornecedor && <th>Fornecedor</th>}
                    <th>Estoque</th>
                    <th>Preço de custo</th>
                    {incluirValorVendaProdutos && <th>Valor venda</th>}
                  </tr>
                </thead>
                <tbody>
                  {produtosRelatorio.map((p) => (
                    <tr key={p.id}>
                      <td>{nomeProdutoRelatorio(p)}</td>
                      {mostrarColunaFornecedor && (
                        <td>{rotuloNomeFantasia(p.artesao_nome_fantasia, p.artesao_razao_social, p.artesao_nome, '—')}</td>
                      )}
                      <td>{p.estoque ?? 0}</td>
                      <td>{formatBRL(p.preco_custo)}</td>
                      {incluirValorVendaProdutos && <td>{formatBRL(p.preco_venda)}</td>}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      {aba === TAB_FISCAL && <RelatorioFiscal dataInicio={dataInicio} dataFim={dataFim} />}

      {!carregando && aba === TAB_VALOR && (
        <section className="relatorios-mais-vendidos">
          <h3>Produtos — preço de custo</h3>
          {filtroCusto.status === 'invalido' || filtroCusto.status === 'invertida' ? (
            <div className="relatorios-empty">
              <p>
                {filtroCusto.status === 'invertida'
                  ? 'O mínimo está acima do máximo'
                  : 'Informe um preço de custo válido'}
              </p>
              <span>
                {filtroCusto.status === 'invertida'
                  ? 'Ajuste a faixa de preço de custo.'
                  : 'Use um valor como 10 ou 10,50.'}
              </span>
            </div>
          ) : produtosValor.length === 0 ? (
            <div className="relatorios-empty">
              <div className="relatorios-empty-icon relatorios-empty-icon-box">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5">
                  <path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z" />
                  <polyline points="3.27 6.96 12 12.01 20.73 6.96" />
                  <line x1="12" y1="22.08" x2="12" y2="12" />
                </svg>
              </div>
              <p>
                {filtroCusto.status === 'ok'
                  ? 'Nenhum produto nessa faixa de preço de custo'
                  : 'Nenhum produto encontrado'}
              </p>
              <span>
                {filtroCusto.status === 'ok'
                  ? 'Nenhum produto cadastrado tem o preço de custo dentro dessa faixa.'
                  : 'Cadastre produtos para visualizar o relatório.'}
              </span>
            </div>
          ) : (
            <div className="relatorios-table-wrapper">
              <table className="relatorios-table">
                <thead>
                  <tr>
                    <th>Produto</th>
                    <th>Fornecedor</th>
                    <th>Estoque</th>
                    <th>Preço de custo</th>
                    <th>Preço de venda</th>
                  </tr>
                </thead>
                <tbody>
                  {produtosValor.map((p) => (
                    <tr key={p.id}>
                      <td>{nomeProdutoRelatorio(p)}</td>
                      <td>{rotuloNomeFantasia(p.artesao_nome_fantasia, p.artesao_razao_social, p.artesao_nome, '—')}</td>
                      <td>{p.estoque ?? 0}</td>
                      <td>{formatBRL(p.preco_custo)}</td>
                      <td>{formatBRL(p.preco_venda)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      {modalVendasArtesaoAberto && (
        <div className="modal-overlay" onClick={fecharModalVendasArtesao}>
          <div
            className="modal-content modal-relatorio-vendas-artesao"
            onClick={e => e.stopPropagation()}
            role="dialog"
            aria-modal="true"
            aria-labelledby="relatorio-vendas-artesao-titulo"
          >
            <div className="modal-header">
              <h3 id="relatorio-vendas-artesao-titulo">Vendas do período</h3>
              <button
                type="button"
                className="modal-close"
                onClick={fecharModalVendasArtesao}
                aria-label="Fechar"
              >
                ×
              </button>
            </div>
            <p className="relatorio-vendas-artesao-desc">
              {textoPeriodoRelatorioPdf(dataInicio, dataFim)}
              {' · '}
              Filtro:{' '}
              {rotuloArtesaoSelecionado()}
            </p>
            {vendasArtesaoCarregando ? (
              <p className="relatorio-vendas-artesao-loading">Carregando...</p>
            ) : vendasArtesaoLista.length === 0 ? (
              <p className="relatorio-vendas-artesao-vazio">Nenhuma venda encontrada neste período.</p>
            ) : (
              <div className="relatorios-table-wrapper relatorio-vendas-artesao-tabela-wrap">
                <table className="relatorios-table">
                  <thead>
                    <tr>
                      <th>Venda</th>
                      <th>Data</th>
                      <th>Total</th>
                      <th>Itens</th>
                      <th aria-label="Ação" />
                    </tr>
                  </thead>
                  <tbody>
                    {vendasArtesaoLista.map(v => (
                      <tr key={v.id}>
                        <td>#{String(v.id).padStart(4, '0')}</td>
                        <td>{formatDataHoraVendaLista(v.data)}</td>
                        <td>{formatBRL(v.valor_total)}</td>
                        <td className="relatorio-vendas-artesao-itens" title={v.itens_resumo || ''}>
                          {v.itens_resumo || '—'}
                        </td>
                        <td>
                          <button
                            type="button"
                            className="relatorio-vendas-artesao-localizar"
                            onClick={() => localizarVendaNoPdv(v.id)}
                          >
                            Localizar
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <div className="relatorio-vendas-artesao-acoes">
              <button type="button" className="modal-btn-cancelar" onClick={fecharModalVendasArtesao}>
                Fechar
              </button>
            </div>
          </div>
        </div>
      )}

      {previewPdf && (
        <div className="modal-overlay" onClick={fecharPreviewPdf}>
          <div
            className="modal-content modal-relatorio-pdf-preview"
            onClick={e => e.stopPropagation()}
            role="dialog"
            aria-modal="true"
            aria-labelledby="relatorio-pdf-preview-title"
          >
            <div className="modal-header">
              <h3 id="relatorio-pdf-preview-title">{previewPdf.titulo}</h3>
              <button
                type="button"
                className="modal-close"
                onClick={fecharPreviewPdf}
                aria-label="Fechar"
              >
                ×
              </button>
            </div>
            <p className="relatorio-pdf-preview-hint">
              Confira o conteúdo abaixo e use <strong>Salvar PDF</strong> para escolher onde exportar o arquivo.
            </p>
            <iframe
              title="Pré-visualização do relatório em PDF"
              src={previewPdf.blobUrl}
              className="relatorio-pdf-preview-frame"
            />
            <div className="relatorio-pdf-preview-acoes">
              <button type="button" className="modal-btn-cancelar" onClick={fecharPreviewPdf}>
                Fechar
              </button>
              <button type="button" className="modal-submit" onClick={handleSalvarPreviewPdf}>
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                  <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
                  <polyline points="7 10 12 15 17 10" />
                  <line x1="12" y1="15" x2="12" y2="3" />
                </svg>
                Salvar PDF
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
