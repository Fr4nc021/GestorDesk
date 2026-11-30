import { useCallback, useEffect, useState } from 'react'
import { formatarMoeda } from '../utils/formacaoPreco'
import { mensagemErro } from '../utils/erros'

function formatarData(valor) {
  if (!valor) return ''
  const d = new Date(String(valor).includes('T') ? valor : String(valor).replace(' ', 'T'))
  return Number.isNaN(d.getTime()) ? String(valor) : d.toLocaleString('pt-BR')
}

/**
 * Cupons cancelados antes do estorno automático: para cada venda, a usuária decide se as peças
 * voltam ao estoque agora ou se o estoque já tinha sido ajustado à mão.
 */
export default function ModalRevisaoCancelados({ onFechar, onAlterado }) {
  const [vendas, setVendas] = useState(null)
  const [erro, setErro] = useState('')
  const [processando, setProcessando] = useState(null)

  const carregar = useCallback(async () => {
    try {
      setVendas(await window.electronAPI.listarVendasCanceladasPendentes())
    } catch (err) {
      setErro(mensagemErro(err, 'Erro ao carregar os cupons cancelados.'))
    }
  }, [])

  useEffect(() => {
    carregar()
  }, [carregar])

  async function resolver(venda, devolver) {
    setProcessando(venda.id)
    setErro('')
    try {
      await window.electronAPI.resolverVendaCancelada(venda.id, devolver)
      setVendas((lista) => lista.filter((v) => v.id !== venda.id))
      onAlterado?.()
    } catch (err) {
      setErro(mensagemErro(err, 'Não foi possível resolver a venda.'))
    } finally {
      setProcessando(null)
    }
  }

  return (
    <div className="modal-overlay" onClick={() => processando == null && onFechar()}>
      <div className="modal-content modal-devolucao-cliente" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h3>Revisar cupons cancelados</h3>
          <button type="button" className="modal-close" onClick={() => processando == null && onFechar()} aria-label="Fechar">
            ×
          </button>
        </div>
        <p className="modal-field-hint">
          Vendas com cupom cancelado cujas peças ainda não voltaram ao estoque. Se o estoque já foi corrigido
          manualmente (veja "Entradas depois"), use <strong>Já estava ajustado</strong> para não somar duas vezes.
          Faça esta revisão em um computador só.
        </p>
        {erro && <p className="config-feedback error">{erro}</p>}
        {!vendas ? (
          <p>Carregando...</p>
        ) : vendas.length === 0 ? (
          <p>Nenhum cupom cancelado pendente de revisão.</p>
        ) : (
          vendas.map((v) => (
            <div key={v.id} className="revisao-cancelado">
              <p>
                <strong>Venda #{v.id}</strong> · {formatarData(v.data)} · {formatarMoeda(v.valor_total)} · cupom nº{' '}
                {v.nota_numero} cancelado em {formatarData(v.cancelada_em)}
              </p>
              <table className="pdv-products-table">
                <thead>
                  <tr>
                    <th>Peça</th>
                    <th>Qtd. vendida</th>
                    <th>Estoque atual</th>
                    <th>Entradas depois</th>
                  </tr>
                </thead>
                <tbody>
                  {v.itens.map((i) => (
                    <tr key={i.produto_id}>
                      <td>{[i.nome, i.variacao].filter(Boolean).join(' - ')}</td>
                      <td>{i.quantidade}</td>
                      <td>{i.estoque_atual}</td>
                      <td>{i.entradas_depois > 0 ? `${i.entradas_depois} (possível ajuste)` : '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <div className="estoque-modal-acoes">
                <button
                  type="button"
                  className="modal-btn-cancelar"
                  disabled={processando != null}
                  onClick={() => resolver(v, false)}
                >
                  Já estava ajustado
                </button>
                <button
                  type="button"
                  className="modal-submit"
                  disabled={processando != null}
                  onClick={() => resolver(v, true)}
                >
                  {processando === v.id ? 'Salvando...' : 'Devolver ao estoque'}
                </button>
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  )
}
