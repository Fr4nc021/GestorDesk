const { app, BrowserWindow, ipcMain, dialog, clipboard, shell } = require('electron')
const path = require('path')
const fs = require('fs')

const DEFAULT_ENV_CONTENT = [
  'SUPABASE_URL=https://jevbemunxafaauyfdikj.supabase.co',
  'SUPABASE_ANON_KEY=eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImpldmJlbXVueGFmYWF1eWZkaWtqIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzMyNzY4ODEsImV4cCI6MjA4ODg1Mjg4MX0.Jnf3Dyod6aVHdeb8O48IHgtVeK4oW0f99eLF9nu7vmc',
  'SUPABASE_AUTH_DOMAIN=gestordesk.local',
  '',
].join('\n')

function resolveGestorDeskEnvPath() {
  const appDataDir = process.env.APPDATA || app.getPath('appData')
  const configDir = path.join(appDataDir, 'gestordesk')
  const envPath = path.join(configDir, '.env')
  return { configDir, envPath }
}

function ensureEnvInAppData() {
  try {
    const { configDir, envPath } = resolveGestorDeskEnvPath()
    if (!fs.existsSync(configDir)) {
      fs.mkdirSync(configDir, { recursive: true })
      console.log(`[ENV] Pasta criada: ${configDir}`)
    }

    if (!fs.existsSync(envPath)) {
      fs.writeFileSync(envPath, DEFAULT_ENV_CONTENT, { encoding: 'utf8', flag: 'wx' })
      console.log(`[ENV] Arquivo .env criado em: ${envPath}`)
    } else {
      console.log(`[ENV] Arquivo .env já existe em: ${envPath}`)
    }

    return envPath
  } catch (err) {
    console.error('[ENV] Falha ao garantir .env no AppData:', err?.message || err)
    return null
  }
}

// Em produção, não confie em .env dentro da pasta de instalação.
// Preferimos carregar do diretório de dados do usuário (Windows: AppData\Roaming\<productName>).
function loadEnv() {
  const fallbackPath = path.join(__dirname, '..', '.env')
  const appDataEnvPath = ensureEnvInAppData()
  try {
    if (appDataEnvPath && fs.existsSync(appDataEnvPath)) {
      require('dotenv').config({ path: appDataEnvPath })
      return
    }
  } catch (_) {
    // Se app.getPath falhar por qualquer motivo, usamos o fallback.
  }
  require('dotenv').config({ path: fallbackPath })
}

loadEnv()

// Banco sempre em userData (dev e instalado): atualizar o app nao troca esse arquivo.
// Sobrescreva com GESTORDESK_DB_PATH no ambiente se precisar de outro caminho.
// Em desenvolvimento (npm start) o app usa uma cópia de testes do banco e não sincroniza com o
// Supabase, para que testes nunca cheguem ao banco oficial da loja. GESTORDESK_SYNC_DEV=1 libera.
{
  const userDataDir = app.getPath('userData')
  if (!process.env.GESTORDESK_DB_PATH) {
    const bancoOficial = path.join(userDataDir, 'database.db')
    if (app.isPackaged) {
      process.env.GESTORDESK_DB_PATH = bancoOficial
    } else {
      const bancoTeste = path.join(userDataDir, 'database-teste.db')
      if (!fs.existsSync(bancoTeste) && fs.existsSync(bancoOficial)) {
        fs.copyFileSync(bancoOficial, bancoTeste)
        console.log(`[DB] Cópia de testes criada: ${bancoTeste}`)
      }
      process.env.GESTORDESK_DB_PATH = bancoTeste
    }
  }
  if (!app.isPackaged && process.env.GESTORDESK_SYNC_DEV !== '1') {
    process.env.GESTORDESK_SYNC_DESATIVADO = '1'
    console.log('[Sync] Desativado em desenvolvimento (banco de testes). Use GESTORDESK_SYNC_DEV=1 para ligar.')
  }
  if (!process.env.GESTORDESK_USER_DATA_DIR) {
    process.env.GESTORDESK_USER_DATA_DIR = userDataDir
  }
}

const { syncWithSupabase, iniciarSyncTimer } = require('./services/syncService')
const { setSupabaseAuthFromAppLogin } = require('./services/supabaseClient')
const {
  criarArtesao,
  listarArtesoes,
  atualizarArtesao,
  excluirArtesao,
  definirArtesaoAtivo,
  criarProduto,
  listarProdutos,
  atualizarProduto,
  atualizarFiscalEmLote,
  excluirProduto,
  definirProdutoAtivo,
  buscarProdutoPorCodigo,
  refazerCodigoBarras,
  criarVenda,
  listarVendas,
  listarVendasDoDia,
  listarVendasPorData,
  listarPagamentosCaixaPorData,
  listarPagamentosCaixaPorPeriodo,
  listarPagamentosCaixaPorPeriodoEProduto,
  listarVendasPorPeriodo,
  listarVendasPorPeriodoEArtesao,
  excluirVenda,
  listarVendasCanceladasPendentes,
  resolverVendaCancelada,
  obterVendaParaEdicao,
  atualizarVenda,
  criarMovimentacaoCaixa,
  adicionarEstoque,
  listarMovimentacoesRecentes,
  listarProdutosMaisVendidos,
  listarMovimentacoesPorPeriodo,
  listarProdutosMaisVendidosPorPeriodo,
  obterResumoVendasPeriodo,
  obterVendasPorDia,
  obterTotalVendasHoje,
  obterLucroPeriodo,
  listarProdutosMaisVendidosPorPeriodoEArtesao,
  contarProdutosPorArtesao,
  obterRelatorioCustoVendasPeriodo,
  obterTotaisPagamentosPorPeriodo,
  validarLogin,
  criarUsuario,
  listarTiposVariacao,
  criarTipoVariacao,
  atualizarTipoVariacao,
  excluirTipoVariacao,
  listarValoresVariacao,
  criarValorVariacao,
  atualizarValorVariacao,
  excluirValorVariacao,
  listarTodosValoresVariacao,
  obterFormacaoPreco,
  salvarFormacaoPreco,
  aplicarPrecoFormacaoEmTodos,
  obterRelatoriosPeriodoPadrao,
  salvarRelatoriosPeriodoPadrao,
  obterConfigFiscal,
  salvarConfigFiscal,
  buscarArtesaoPorDocumento,
  buscarNotaEntradaPorChave,
  importarNotaEntrada,
  listarNotasEntrada,
  listarItensNotaEntrada,
  excluirNotaEntrada,
  corrigirItemNotaEntrada,
  juntarProdutos,
  notasEntradaEstoqueManual,
  definirNotasEntradaEstoqueManual,
  listarVinculosNotaEntrada,
  registrarDevolucaoArtesao,
  registrarDevolucaoArtesaoAvulsa,
  listarPecasDevolviveisArtesao,
  listarDevolucoesArtesao,
  cancelarDevolucaoArtesao,
  listarNotasFiscais,
  listarVendasComCupom,
  sugerirCest,
  pendenciasFiscaisDasVendas,
  definirFiscalProduto,
  detalharVenda,
  listarInutilizacoes,
  importarTabelaIbpt,
  situacaoTabelaIbpt,
  contarCuponsPendentes,
  calcularDevolucaoSimbolica,
  registrarDevolucaoSimbolica,
  obterVendaParaDevolucaoCliente,
  registrarDevolucaoCliente,
  resumoFiscalPeriodo,
  listarCuponsPeriodo,
  obterXmlNotaEntrada,
} = require('./database')
const {
  emitirNfceDaVenda,
  emitirNfeDevolucao,
  emitirNfeDevolucaoCliente,
  atualizarSituacaoNota,
  cancelarNota,
  inutilizarNumeracao,
  buracosNumeracao,
  reenviarPendentes,
  gerarZipXmls,
  cuponsParaPdf,
  urlDanfe,
} = require('./services/nfceService')
const {
  buscarNotasRecebidas,
  baixarXmlNotaRecebida,
  baixarDanfeNotaRecebida,
} = require('./services/notasRecebidasService')

// CLI: criar usuário e sair — node electron/main.cjs não funciona; use: npx electron . criar-usuario LOGIN SENHA
if (process.argv[2] === 'criar-usuario' && process.argv[3] && process.argv[4]) {
  const login = process.argv[3]
  const senha = process.argv[4]
  try {
    criarUsuario(login, senha)
    console.log('Usuário "%s" criado com sucesso.', login)
  } catch (err) {
    console.error(err.message)
    process.exit(1)
  }
  process.exit(0)
}

const { criarFluxoEncerramento, TIMEOUT_ENCERRAMENTO_MS } = require('./atualizacaoPolitica.cjs')
const {
  verificarAtualizacoes,
  obterEstadoAtualizacao,
  atualizacaoBaixada,
  executarInstalacao,
} = require('./updater.cjs')

function createWindow() {
  const iconPath = path.join(__dirname, '..', 'build', 'icon.ico')
  const win = new BrowserWindow({
    width: 420,
    height: 550,
    show: false,
    backgroundColor: '#f0f0f0',
    ...(fs.existsSync(iconPath) ? { icon: iconPath } : {}),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  })

  if (app.isPackaged) {
    // Em produção, carrega o index.html gerado pelo Vite
    const indexPath = path.join(__dirname, '..', 'dist', 'index.html')
    win.loadFile(indexPath)
  } else {
    // Em desenvolvimento, usa o servidor do Vite
    win.loadURL('http://localhost:5173')
  }

  win.once('ready-to-show', () => {
    win.show()
    verificarAtualizacoes()
  })
}

// Usuarios
ipcMain.handle('validar-login', async (_, login, senha) => {
  const user = validarLogin(login, senha)
  if (user) {
    setSupabaseAuthFromAppLogin(login, senha)
    // Aguarda o sync terminar antes de liberar o app — assim variações e demais dados do Supabase
    // já estarão no banco local quando o usuário navegar para Produtos/Dashboard.
    await syncWithSupabase().catch(() => {})
  }
  return user
})
ipcMain.handle('criar-usuario', (_, login, senha) => criarUsuario(login, senha))
ipcMain.handle('login-success-resize', (event) => {
  const win = BrowserWindow.fromWebContents(event.sender)
  if (win) {
    win.setSize(1200, 800)
    win.center()
  }
})
ipcMain.handle('login-show-resize', (event) => {
  const win = BrowserWindow.fromWebContents(event.sender)
  if (win) {
    win.setSize(420, 550)
    win.center()
  }
})


// IPC Handlers
ipcMain.handle('criar-artesao', (_, data) => criarArtesao(data))
ipcMain.handle('listar-artesoes', () => listarArtesoes())
ipcMain.handle('atualizar-artesao', (_, id, data) => atualizarArtesao(id, data))
ipcMain.handle('excluir-artesao', (_, id) => excluirArtesao(id))
ipcMain.handle('definir-artesao-ativo', (_, id, ativo) => definirArtesaoAtivo(id, ativo))

ipcMain.handle('criar-produto', (_, data) => criarProduto(data))
ipcMain.handle('listar-produtos', () => listarProdutos())
ipcMain.handle('atualizar-produto', (_, id, data) => atualizarProduto(id, data))
ipcMain.handle('atualizar-fiscal-em-lote', (_, ids, data) => atualizarFiscalEmLote(ids, data))
ipcMain.handle('excluir-produto', (_, id) => excluirProduto(id))
ipcMain.handle('definir-produto-ativo', (_, id, ativo) => definirProdutoAtivo(id, ativo))
ipcMain.handle('buscar-produto-por-codigo', (_, codigo) => buscarProdutoPorCodigo(codigo))
ipcMain.handle('refazer-codigo-barras', (_, id) => refazerCodigoBarras(id))

ipcMain.handle('listar-tipos-variacao', () => listarTiposVariacao())
ipcMain.handle('criar-tipo-variacao', (_, data) => criarTipoVariacao(data))
ipcMain.handle('atualizar-tipo-variacao', (_, id, data) => atualizarTipoVariacao(id, data))
ipcMain.handle('excluir-tipo-variacao', (_, id) => excluirTipoVariacao(id))
ipcMain.handle('listar-valores-variacao', (_, tipoVariacaoId) => listarValoresVariacao(tipoVariacaoId))
ipcMain.handle('criar-valor-variacao', (_, data) => criarValorVariacao(data))
ipcMain.handle('atualizar-valor-variacao', (_, id, data) => atualizarValorVariacao(id, data))
ipcMain.handle('excluir-valor-variacao', (_, id) => excluirValorVariacao(id))
ipcMain.handle('listar-todos-valores-variacao', () => listarTodosValoresVariacao())

ipcMain.handle('obter-formacao-preco', () => obterFormacaoPreco())
ipcMain.handle('salvar-formacao-preco', (_, data) => salvarFormacaoPreco(data))
ipcMain.handle('aplicar-preco-formacao-em-todos', (_, multiplicador) => aplicarPrecoFormacaoEmTodos(multiplicador))
ipcMain.handle('obter-relatorios-periodo-padrao', () => obterRelatoriosPeriodoPadrao())
ipcMain.handle('salvar-relatorios-periodo-padrao', (_, data) => salvarRelatoriosPeriodoPadrao(data))
ipcMain.handle('obter-config-fiscal', () => obterConfigFiscal())
ipcMain.handle('salvar-config-fiscal', (_, data) => salvarConfigFiscal(data))
/** Salva a configuração fiscal (com os tokens da Focus) num arquivo, para levar a outro computador. */
ipcMain.handle('exportar-config-fiscal', async (event) => {
  const win = BrowserWindow.fromWebContents(event.sender)
  const result = await dialog.showSaveDialog(win, {
    title: 'Exportar configuração fiscal',
    defaultPath: 'configuracao-fiscal.json',
    filters: [{ name: 'Configuração fiscal', extensions: ['json'] }],
  })
  if (result.canceled || !result.filePath) return null
  const arquivo = { tipo: 'gestordesk-config-fiscal', versao: 1, exportado_em: new Date().toISOString(), config: obterConfigFiscal() }
  fs.writeFileSync(result.filePath, JSON.stringify(arquivo, null, 2), 'utf8')
  return { caminho: result.filePath }
})
/** Lê o arquivo exportado e grava a configuração fiscal (com as mesmas validações da tela). */
ipcMain.handle('importar-config-fiscal', async (event) => {
  const win = BrowserWindow.fromWebContents(event.sender)
  const result = await dialog.showOpenDialog(win, {
    title: 'Importar configuração fiscal',
    filters: [{ name: 'Configuração fiscal', extensions: ['json'] }],
    properties: ['openFile'],
  })
  if (result.canceled || !result.filePaths?.[0]) return null
  let arquivo
  try {
    arquivo = JSON.parse(fs.readFileSync(result.filePaths[0], 'utf8'))
  } catch {
    throw new Error('Arquivo inválido.')
  }
  if (arquivo?.tipo !== 'gestordesk-config-fiscal' || !arquivo.config) {
    throw new Error('Este arquivo não é uma configuração fiscal exportada pelo GestorDesk.')
  }
  return salvarConfigFiscal({ ...obterConfigFiscal(), ...arquivo.config })
})
ipcMain.handle('buscar-artesao-por-documento', (_, documento) => buscarArtesaoPorDocumento(documento))
ipcMain.handle('buscar-nota-entrada-por-chave', (_, chave) => buscarNotaEntradaPorChave(chave))
ipcMain.handle('importar-nota-entrada', (_, data) => importarNotaEntrada(data))
ipcMain.handle('listar-notas-entrada', () => listarNotasEntrada())
ipcMain.handle('listar-itens-nota-entrada', (_, notaId) => listarItensNotaEntrada(notaId))
ipcMain.handle('excluir-nota-entrada', (_, id) => excluirNotaEntrada(id))
ipcMain.handle('corrigir-item-nota-entrada', (_, dados) => corrigirItemNotaEntrada(dados))
ipcMain.handle('juntar-produtos', (_, dados) => juntarProdutos(dados))
ipcMain.handle('notas-entrada-estoque-manual', () => notasEntradaEstoqueManual())
ipcMain.handle('definir-notas-entrada-estoque-manual', (_, ativo) => definirNotasEntradaEstoqueManual(ativo))
ipcMain.handle('listar-vinculos-nota-entrada', (_, artesaoId) => listarVinculosNotaEntrada(artesaoId))
ipcMain.handle('registrar-devolucao-artesao', (_, dados) => registrarDevolucaoArtesao(dados))
ipcMain.handle('registrar-devolucao-artesao-avulsa', (_, dados) => registrarDevolucaoArtesaoAvulsa(dados))
ipcMain.handle('listar-pecas-devolviveis-artesao', (_, artesaoId) => listarPecasDevolviveisArtesao(artesaoId))
ipcMain.handle('listar-devolucoes-artesao', (_, notaEntradaId) => listarDevolucoesArtesao(notaEntradaId ?? null))
ipcMain.handle('cancelar-devolucao-artesao', (_, id) => cancelarDevolucaoArtesao(id))
ipcMain.handle('emitir-nfce-venda', (_, vendaId, opcoes) => emitirNfceDaVenda(vendaId, opcoes || {}))
ipcMain.handle('emitir-nfe-devolucao', (_, devolucaoId) => emitirNfeDevolucao(devolucaoId))
ipcMain.handle('atualizar-situacao-nota', (_, notaId) => atualizarSituacaoNota(notaId))
ipcMain.handle('cancelar-nfce', (_, notaId, justificativa) => cancelarNota(notaId, justificativa))
ipcMain.handle('listar-notas-fiscais', (_, filtros) => listarNotasFiscais(filtros || {}))
ipcMain.handle('listar-vendas-com-cupom', (_, filtros) => listarVendasComCupom(filtros || {}))
ipcMain.handle('sugerir-cest', (_, ncm) => sugerirCest(ncm))
ipcMain.handle('pendencias-fiscais-vendas', (_, vendaIds) => pendenciasFiscaisDasVendas(vendaIds))
ipcMain.handle('definir-fiscal-produto', (_, produtoId, dados) => definirFiscalProduto(produtoId, dados || {}))
ipcMain.handle('detalhar-venda', (_, vendaId) => detalharVenda(vendaId))
ipcMain.handle('buracos-numeracao', () => buracosNumeracao())
ipcMain.handle('contar-cupons-pendentes', () => contarCuponsPendentes())
ipcMain.handle('calcular-devolucao-simbolica', (_, filtros) => calcularDevolucaoSimbolica(filtros || {}))
ipcMain.handle('registrar-devolucao-simbolica', (_, dados) => registrarDevolucaoSimbolica(dados || {}))
ipcMain.handle('obter-venda-para-devolucao-cliente', (_, vendaId) => obterVendaParaDevolucaoCliente(vendaId))
ipcMain.handle('registrar-devolucao-cliente', (_, dados) => registrarDevolucaoCliente(dados || {}))
ipcMain.handle('emitir-nfe-devolucao-cliente', (_, id) => emitirNfeDevolucaoCliente(id))
ipcMain.handle('resumo-fiscal-periodo', (_, dataInicio, dataFim) => resumoFiscalPeriodo(dataInicio, dataFim))
ipcMain.handle('listar-cupons-periodo', (_, dataInicio, dataFim) =>
  listarCuponsPeriodo({ dataInicio, dataFim, ambiente: obterConfigFiscal().ambiente })
)
/** Relação dos cupons do período em planilha (.xlsx): nº, emissão, valor e forma de recebimento. */
ipcMain.handle('exportar-cupons-planilha', async (event, dataInicio, dataFim) => {
  const { criarXlsx } = require('./services/planilha')
  const cupons = listarCuponsPeriodo({ dataInicio, dataFim, ambiente: obterConfigFiscal().ambiente })
  if (cupons.length === 0) throw new Error('Nenhum cupom emitido no período.')
  const win = BrowserWindow.fromWebContents(event.sender)
  const result = await dialog.showSaveDialog(win, {
    title: 'Salvar relação de cupons',
    defaultPath: `Cupons ${dataInicio} a ${dataFim}.xlsx`,
    filters: [{ name: 'Planilha do Excel', extensions: ['xlsx'] }],
  })
  if (result.canceled || !result.filePath) return null

  const formas = [
    ['dinheiro', 'Dinheiro'],
    ['credito', 'Cartão de crédito'],
    ['debito', 'Cartão de débito'],
    ['pix', 'Pix'],
  ]
  const nomeForma = (f) => formas.find(([id]) => id === f)?.[1] || f
  const linhas = cupons.map((c) => {
    const valorDe = (f) => c.pagamentos.filter((p) => p.forma === f).reduce((s, p) => s + p.valor, 0)
    return [
      Number(c.numero) || c.numero,
      c.serie,
      c.emitido_em,
      c.valor_total,
      c.pagamentos.map((p) => nomeForma(p.forma)).join(' + '),
      ...formas.map(([f]) => valorDe(f) || null),
      c.status === 'cancelado' ? 'Cancelado' : 'Autorizado',
      c.chave,
    ]
  })
  const fim = linhas.length + 1
  const autorizados = cupons.filter((c) => c.status === 'autorizado')
  const somaAutorizada = (coluna, valor) => ({
    formula: `SUMIF($J$2:$J$${fim},"Autorizado",${coluna}2:${coluna}${fim})`,
    valor: Math.round(valor * 100) / 100,
    tipo: 'moeda',
    negrito: true,
  })
  const soma = (f) => autorizados.reduce((s, c) => s + c.pagamentos.filter((p) => p.forma === f).reduce((x, p) => x + p.valor, 0), 0)
  const rodape = [
    [
      { valor: 'Total (só autorizados)', negrito: true },
      null,
      null,
      somaAutorizada('D', autorizados.reduce((s, c) => s + c.valor_total, 0)),
      null,
      ...formas.map(([f], i) => somaAutorizada(String.fromCharCode(70 + i), soma(f))),
    ],
    [
      { valor: 'Cupons autorizados', negrito: true },
      null,
      null,
      { formula: `COUNTIF($J$2:$J$${fim},"Autorizado")`, valor: autorizados.length },
    ],
  ]
  const buffer = criarXlsx({
    nomeAba: 'Cupons',
    colunas: [
      { titulo: 'Cupom nº', largura: 10, tipo: 'inteiro' },
      { titulo: 'Série', largura: 7 },
      { titulo: 'Data de emissão', largura: 17, tipo: 'data' },
      { titulo: 'Valor', largura: 13, tipo: 'moeda' },
      { titulo: 'Forma de recebimento', largura: 30 },
      ...formas.map(([, titulo]) => ({ titulo, largura: 16, tipo: 'moeda' })),
      { titulo: 'Situação', largura: 12 },
      { titulo: 'Chave de acesso', largura: 48 },
    ],
    linhas,
    rodape,
  })
  fs.writeFileSync(result.filePath, buffer)
  return { total: cupons.length, caminho: result.filePath }
})
ipcMain.handle('exportar-xmls-periodo', async (event, dataInicio, dataFim) => {
  const { buffer, total, faltando } = await gerarZipXmls(dataInicio, dataFim)
  const win = BrowserWindow.fromWebContents(event.sender)
  const result = await dialog.showSaveDialog(win, {
    title: 'Salvar XMLs do período',
    defaultPath: `XMLs ${dataInicio} a ${dataFim}.zip`,
    filters: [{ name: 'Arquivo ZIP', extensions: ['zip'] }],
  })
  if (result.canceled || !result.filePath) return null
  fs.writeFileSync(result.filePath, buffer)
  return { total, faltando, caminho: result.filePath }
})
/** Junta o DANFCe de todos os cupons autorizados do período num único PDF (um cupom por página). */
ipcMain.handle('exportar-cupons-pdf', async (event, dataInicio, dataFim) => {
  const { cupons, faltando } = await cuponsParaPdf(dataInicio, dataFim)
  if (cupons.length === 0) throw new Error('Nenhum cupom autorizado no período.')
  const win = BrowserWindow.fromWebContents(event.sender)
  const result = await dialog.showSaveDialog(win, {
    title: 'Salvar cupons do período',
    defaultPath: `Cupons ${dataInicio} a ${dataFim}.pdf`,
    filters: [{ name: 'PDF', extensions: ['pdf'] }],
  })
  if (result.canceled || !result.filePath) return null

  const { PDFDocument } = require('pdf-lib')
  const final = await PDFDocument.create()
  const janela = new BrowserWindow({
    show: false,
    width: 420,
    height: 760,
    webPreferences: { contextIsolation: true, nodeIntegration: false },
  })
  let falhas = faltando
  try {
    for (const cupom of cupons) {
      try {
        await janela.loadURL(cupom.url)
        const { largura, altura } = await janela.webContents.executeJavaScript(`
          Promise.all([...document.images].map((img) => img.complete ? null
            : new Promise((ok) => { img.onload = img.onerror = ok })))
            .then(() => ({
              largura: document.documentElement.scrollWidth,
              altura: document.documentElement.scrollHeight,
            }))
        `)
        // 80mm de largura, altura proporcional ao cupom (em polegadas).
        const larguraPol = 80 / 25.4
        const pdf = await janela.webContents.printToPDF({
          printBackground: true,
          margins: { top: 0, bottom: 0, left: 0, right: 0 },
          pageSize: { width: larguraPol, height: (altura / largura) * larguraPol + 0.2 },
        })
        const doc = await PDFDocument.load(pdf)
        const paginas = await final.copyPages(doc, doc.getPageIndices())
        paginas.forEach((p) => final.addPage(p))
      } catch {
        falhas += 1
      }
    }
  } finally {
    janela.destroy()
  }
  if (final.getPageCount() === 0) throw new Error('Não foi possível baixar nenhum cupom.')
  fs.writeFileSync(result.filePath, await final.save())
  return { total: cupons.length - (falhas - faltando), faltando: falhas, caminho: result.filePath }
})
ipcMain.handle('inutilizar-numeracao', (_, dados) => inutilizarNumeracao(dados || {}))
ipcMain.handle('listar-inutilizacoes', () => listarInutilizacoes())
ipcMain.handle('situacao-tabela-ibpt', () => situacaoTabelaIbpt())
ipcMain.handle('importar-tabela-ibpt', async (event) => {
  const win = BrowserWindow.fromWebContents(event.sender)
  const result = await dialog.showOpenDialog(win, {
    title: 'Tabela do IBPT (CSV do De Olho no Imposto)',
    filters: [{ name: 'CSV', extensions: ['csv'] }],
    properties: ['openFile'],
  })
  if (result.canceled || !result.filePaths?.[0]) return null
  const buffer = fs.readFileSync(result.filePaths[0])
  // O CSV do IBPT vem em Latin-1; se não houver bytes inválidos em UTF-8, usa UTF-8.
  const texto = buffer.toString('utf8')
  return importarTabelaIbpt(texto.includes('�') ? buffer.toString('latin1') : texto)
})
/** Abre o DANFCe/DANFE só para ver, sem imprimir. */
ipcMain.handle('visualizar-nota', async (event, notaId) => {
  const { url, modelo } = await urlDanfe(notaId)
  if (modelo === '55') {
    await shell.openExternal(url)
    return { ok: true }
  }
  const janela = new BrowserWindow({
    parent: BrowserWindow.fromWebContents(event.sender) || undefined,
    width: 420,
    height: 760,
    title: 'Cupom fiscal',
    autoHideMenuBar: true,
    webPreferences: { contextIsolation: true, nodeIntegration: false },
  })
  await janela.loadURL(url)
  return { ok: true }
})
ipcMain.handle('buscar-notas-recebidas', () => buscarNotasRecebidas())
ipcMain.handle('baixar-xml-nota-recebida', (_, chave) => baixarXmlNotaRecebida(chave))
/** Abre o DANFE da nota de entrada no visualizador de PDF do computador (de lá dá para imprimir). */
// Primeiro tenta o DANFE oficial da Focus; se a nota não estiver lá (XML importado de arquivo),
// monta o DANFE a partir do XML guardado na importação.
async function gerarDanfeDoXml(xml, pasta, nomeBase) {
  const { htmlDanfe } = require('./services/danfeLocal')
  const arquivoHtml = path.join(pasta, `${nomeBase}.html`)
  fs.writeFileSync(arquivoHtml, htmlDanfe(xml), 'utf8')
  const janela = new BrowserWindow({
    show: false,
    width: 900,
    height: 1200,
    webPreferences: { contextIsolation: true, nodeIntegration: false },
  })
  try {
    await janela.loadFile(arquivoHtml)
    const titulo = await janela.webContents.executeJavaScript('document.title')
    if (titulo !== 'DANFE pronto') {
      const texto = await janela.webContents.executeJavaScript('document.body.innerText')
      throw new Error(texto || 'Não foi possível montar o DANFE a partir do XML.')
    }
    return await janela.webContents.printToPDF({ printBackground: true, pageSize: 'A4' })
  } finally {
    janela.destroy()
    fs.rmSync(arquivoHtml, { force: true })
  }
}

ipcMain.handle('abrir-danfe-nota-entrada', async (_, chave) => {
  const pasta = path.join(app.getPath('temp'), 'gestordesk-danfe')
  fs.mkdirSync(pasta, { recursive: true })
  const nomeBase = `NFe-${String(chave).replace(/\D/g, '')}`
  let pdf
  try {
    pdf = await baixarDanfeNotaRecebida(chave)
  } catch (errFocus) {
    const xml = obterXmlNotaEntrada(chave)
    if (!xml) throw errFocus
    pdf = await gerarDanfeDoXml(xml, pasta, nomeBase)
  }
  const arquivo = path.join(pasta, `${nomeBase}.pdf`)
  fs.writeFileSync(arquivo, pdf)
  const erro = await shell.openPath(arquivo)
  if (erro) throw new Error(`Não foi possível abrir o PDF: ${erro}`)
  return { ok: true }
})
ipcMain.handle('imprimir-nfce', async (event, notaId) => {
  const { url, modelo } = await urlDanfe(notaId)
  // DANFE da NF-e é PDF: abre no visualizador do computador.
  if (modelo === '55') {
    await shell.openExternal(url)
    return { ok: true }
  }
  const pai = BrowserWindow.fromWebContents(event.sender)
  const janela = new BrowserWindow({
    parent: pai || undefined,
    width: 420,
    height: 760,
    title: 'Cupom fiscal',
    autoHideMenuBar: true,
    webPreferences: { contextIsolation: true, nodeIntegration: false },
  })
  await janela.loadURL(url)
  // Espera logo e QR Code carregarem e mede a página para caber no papel de 80mm.
  const { largura, altura } = await janela.webContents.executeJavaScript(`
    Promise.all([...document.images].map((img) => img.complete ? null
      : new Promise((ok) => { img.onload = img.onerror = ok })))
      .then(() => ({
        largura: document.documentElement.scrollWidth,
        altura: document.documentElement.scrollHeight,
      }))
  `)
  const larguraPapel = 80000 // mícrons
  janela.webContents.print(
    {
      ...(await opcoesImpressao(janela.webContents, IMPRESSORA_CUPOM)),
      margins: { marginType: 'none' },
      pageSize: { width: larguraPapel, height: Math.ceil((altura / largura) * larguraPapel) + 5000 },
    },
    () => {},
  )
  return { ok: true }
})

// Impressoras fixas por tipo de impressão (nomes como estão no Windows).
const IMPRESSORA_CUPOM = 'MP-4200 TH'
const IMPRESSORA_ETIQUETA = 'LABEL'

// Abre o diálogo de impressão já com a impressora indicada, se ela existir.
async function opcoesImpressao(webContents, nome) {
  const impressoras = await webContents.getPrintersAsync()
  if (impressoras.some((p) => p.name === nome)) {
    return { silent: false, printBackground: true, deviceName: nome }
  }
  return { silent: false, printBackground: true }
}

ipcMain.handle('criar-venda', (_, data) => criarVenda(data))
ipcMain.handle('listar-vendas', () => listarVendas())
ipcMain.handle('listar-vendas-do-dia', () => listarVendasDoDia())
ipcMain.handle('criar-movimentacao-caixa', (_, data) => criarMovimentacaoCaixa(data))

//caixa filtro por data
ipcMain.handle('listar-vendas-por-data', (_, data) => listarVendasPorData(data))
ipcMain.handle('listar-pagamentos-caixa-por-data', (_, data) => listarPagamentosCaixaPorData(data))
ipcMain.handle('listar-pagamentos-caixa-por-periodo', (_, dataInicio, dataFim) =>
  listarPagamentosCaixaPorPeriodo(dataInicio, dataFim),
)
ipcMain.handle('listar-pagamentos-caixa-por-periodo-e-produto', (_, dataInicio, dataFim, produtoId) =>
  listarPagamentosCaixaPorPeriodoEProduto(dataInicio, dataFim, produtoId),
)
ipcMain.handle('listar-vendas-por-periodo', (_, dataInicio, dataFim) => listarVendasPorPeriodo(dataInicio, dataFim))
ipcMain.handle('listar-vendas-por-periodo-e-artesao', (_, dataInicio, dataFim, artesaoId) =>
  listarVendasPorPeriodoEArtesao(dataInicio, dataFim, artesaoId ?? null),
)
ipcMain.handle('excluir-venda', (_, id) => excluirVenda(id))
ipcMain.handle('listar-vendas-canceladas-pendentes', () => listarVendasCanceladasPendentes())
ipcMain.handle('resolver-venda-cancelada', (_, vendaId, devolverEstoque) => resolverVendaCancelada(vendaId, !!devolverEstoque))
ipcMain.handle('obter-venda-para-edicao', (_, id) => obterVendaParaEdicao(id))
ipcMain.handle('atualizar-venda', (_, id, data) => atualizarVenda(id, data))

ipcMain.handle('imprimir-etiquetas', async (event) => {
  const win = BrowserWindow.fromWebContents(event.sender)
  if (!win || !win.webContents) return { error: 'Janela não encontrada' }
  return win.webContents.print(await opcoesImpressao(win.webContents, IMPRESSORA_ETIQUETA))
})

ipcMain.handle('copiar-texto', (_, texto) => {
  clipboard.writeText(String(texto ?? ''))
  return true
})

ipcMain.handle('salvar-relatorio-pdf', async (event, pdfBase64, filename) => {
  const win = BrowserWindow.fromWebContents(event.sender)
  let result
  try {
    result = await dialog.showSaveDialog(win, {
      defaultPath: filename,
      filters: [{ name: 'PDF', extensions: ['pdf'] }],
    })
  } finally {
    if (win && !win.isDestroyed()) win.focus()
  }
  if (result.canceled) return { canceled: true }
  const buffer = Buffer.from(pdfBase64, 'base64')
  fs.writeFileSync(result.filePath, buffer)
  return { ok: true, path: result.filePath }
})

// Estoque
ipcMain.handle('adicionar-estoque', (_, produtoId, quantidade, origem) => 
  adicionarEstoque(produtoId, quantidade, origem))
ipcMain.handle('listar-movimentacoes-recentes', (_, limite) => 
  listarMovimentacoesRecentes(limite))
ipcMain.handle('listar-produtos-mais-vendidos', () => 
  listarProdutosMaisVendidos())
ipcMain.handle('listar-movimentacoes-por-periodo', (_, dataInicio, dataFim) => 
  listarMovimentacoesPorPeriodo(dataInicio, dataFim))
ipcMain.handle('listar-produtos-mais-vendidos-por-periodo', (_, dataInicio, dataFim) => 
  listarProdutosMaisVendidosPorPeriodo(dataInicio, dataFim))

// Relatórios
ipcMain.handle('obter-resumo-vendas-periodo', (_, dataInicio, dataFim, artesaoId, opcoes) => 
  obterResumoVendasPeriodo(dataInicio, dataFim, artesaoId ?? null, opcoes || {}))
ipcMain.handle('obter-vendas-por-dia', (_, dataInicio, dataFim, artesaoId, opcoes) => 
  obterVendasPorDia(dataInicio, dataFim, artesaoId ?? null, opcoes || {}))
ipcMain.handle('obter-total-vendas-hoje', () => obterTotalVendasHoje())
ipcMain.handle('obter-lucro-periodo', (_, dataInicio, dataFim) => 
  obterLucroPeriodo(dataInicio, dataFim))
ipcMain.handle('listar-produtos-mais-vendidos-por-periodo-e-artesao', (_, dataInicio, dataFim, artesaoId) => 
  listarProdutosMaisVendidosPorPeriodoEArtesao(dataInicio, dataFim, artesaoId ?? null))
ipcMain.handle('contar-produtos-por-artesao', (_, artesaoId, opcoes) => 
  contarProdutosPorArtesao(artesaoId, opcoes || {}))
ipcMain.handle('obter-relatorio-custo-vendas-periodo', (_, dataInicio, dataFim, artesaoId, opcoes) => 
  obterRelatorioCustoVendasPeriodo(dataInicio, dataFim, artesaoId ?? null, opcoes || {}))
ipcMain.handle('obter-totais-pagamentos-por-periodo', (_, dataInicio, dataFim) =>
  obterTotaisPagamentosPorPeriodo(dataInicio, dataFim))

// Sincronização manual disparada pela interface
ipcMain.handle('sync-agora', async () => {
  try {
    const resultado = await syncWithSupabase()
    return resultado
  } catch (err) {
    return { success: false, error: err?.message || String(err) }
  }
})

const fluxoEncerramento = criarFluxoEncerramento({
  sincronizar: () => syncWithSupabase(),
  instalar: () => executarInstalacao(),
  sair: () => app.quit(),
  timeoutMs: TIMEOUT_ENCERRAMENTO_MS,
})

ipcMain.handle('atualizacao:estado', () => obterEstadoAtualizacao())
ipcMain.handle('atualizacao:verificar', () => verificarAtualizacoes())
ipcMain.handle('atualizacao:instalar', () => {
  const pedido = fluxoEncerramento.pedirInstalacao(atualizacaoBaixada())
  if (pedido.ok) app.quit()
  return { ok: Boolean(pedido.ok), reason: pedido.reason || null }
})

// Sincronização ao fechar: tenta enviar pendentes antes de encerrar.
// A instalação de atualização usa o mesmo gancho e só chama quitAndInstall depois do sync ou do timeout.
app.on('before-quit', (event) => {
  const resultado = fluxoEncerramento.beforeQuit()
  if (resultado.preventDefault) event.preventDefault()
})

app.whenReady().then(() => {
  createWindow()
  iniciarSyncTimer()
  // Cupons que ficaram sem internet: tenta de novo a cada 5 minutos.
  setTimeout(() => reenviarPendentes(), 60 * 1000)
  setInterval(() => reenviarPendentes(), 5 * 60 * 1000)
})
