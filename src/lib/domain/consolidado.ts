/**
 * Visão consolidada — Sousa Araújo vs Concorrentes.
 *
 * Diferente do dashboard por empreendimento (dashboard.ts), aqui não há
 * ranking nem lista de itens: somam-se os números do lado próprio (todos os
 * empreendimentos da empresa no escopo) contra a soma dos concorrentes,
 * numa única competência.
 *
 * As fórmulas são as MESMAS já confirmadas na especificação (seções 29–32),
 * apenas aplicadas a dois agregados:
 *   - Estoque / Oferta        = soma dos estoques (seção 29)
 *   - Vendas                   = soma das vendas   (seção 30)
 *   - Representatividade       = estoque_lado / oferta_total (seção 31)
 *   - VSO (líquido)            = vendas_lado / (estoque_lado + vendas_lado)
 *   - VSO bruto                = vendas_lado / total de unidades do lado, só
 *     com os itens que têm o total de unidades no cadastro
 *   - Estoque bruto            = estoque_lado + vendas_lado
 *
 * Isto NÃO é o "VSO consolidado de 15,71%" da seção 34 (regra desconhecida,
 * proibida): é uma agregação transparente pedida pela gestão para comparar a
 * rede própria com o mercado concorrente.
 */
import { calcularEstoqueBruto, calcularRepresentatividade, calcularVso, calcularVsoBruto } from "./dashboard";

export interface EntradaConsolidado {
  /** Soma do estoque próprio (DADOS_PROPRIOS_MENSAIS) no escopo/competência. */
  sousaEstoque: number;
  /** Soma das vendas próprias no escopo/competência. */
  sousaVendas: number;
  /** Soma do estoque dos concorrentes (COLETAS_MENSAIS) no escopo/competência. */
  concEstoque: number;
  /** Soma das vendas dos concorrentes no escopo/competência. */
  concVendas: number;
  /** Total de unidades dos empreendimentos Sousa com dado (só os que têm o total no cadastro). */
  sousaTotalUnidades?: number;
  /** Vendas só dos empreendimentos Sousa que têm o total de unidades no cadastro. */
  sousaVendasComTotal?: number;
  /** Total de unidades dos concorrentes com dado (só os que têm o total no cadastro). */
  concTotalUnidades?: number;
  /** Vendas só dos concorrentes que têm o total de unidades no cadastro. */
  concVendasComTotal?: number;
}

export interface LadoConsolidado {
  estoque: number;
  vendas: number;
  /** Fração 0..1 do estoque total (próprio + concorrentes). */
  representatividade: number;
  /** VSO líquido, fração 0..1: vendas / (estoque + vendas) do próprio lado; 0 sem estoque nem vendas. */
  vso: number;
  /** Estoque + vendas do mês. */
  estoqueBruto: number;
  /** Total de unidades dos itens do lado que têm o total no cadastro (0 se nenhum). */
  totalUnidades: number;
  /** VSO bruto, fração 0..1: vendas ÷ total de unidades; null sem total de unidades. */
  vsoBruto: number | null;
}

export interface ResultadoConsolidado {
  sousa: LadoConsolidado;
  concorrentes: LadoConsolidado;
  /** Oferta = estoque próprio + estoque concorrentes. */
  ofertaTotal: number;
  /** Vendas totais = vendas próprias + vendas concorrentes. */
  vendasTotais: number;
  /** VSO de mercado = vendas totais / (oferta total + vendas totais). */
  vsoMercado: number;
  /** VSO bruto de mercado = vendas ÷ total de unidades (só itens com o total no cadastro). */
  vsoBrutoMercado: number | null;
}

export function calcularConsolidado(e: EntradaConsolidado): ResultadoConsolidado {
  const ofertaTotal = e.sousaEstoque + e.concEstoque;
  const vendasTotais = e.sousaVendas + e.concVendas;

  const sTotal = e.sousaTotalUnidades ?? 0;
  const cTotal = e.concTotalUnidades ?? 0;
  const sVendasT = e.sousaVendasComTotal ?? 0;
  const cVendasT = e.concVendasComTotal ?? 0;

  return {
    sousa: {
      estoque: e.sousaEstoque,
      vendas: e.sousaVendas,
      representatividade: calcularRepresentatividade(e.sousaEstoque, ofertaTotal),
      vso: calcularVso(e.sousaVendas, e.sousaEstoque),
      estoqueBruto: calcularEstoqueBruto(e.sousaEstoque, e.sousaVendas),
      totalUnidades: sTotal,
      vsoBruto: calcularVsoBruto(sVendasT, sTotal),
    },
    concorrentes: {
      estoque: e.concEstoque,
      vendas: e.concVendas,
      representatividade: calcularRepresentatividade(e.concEstoque, ofertaTotal),
      vso: calcularVso(e.concVendas, e.concEstoque),
      estoqueBruto: calcularEstoqueBruto(e.concEstoque, e.concVendas),
      totalUnidades: cTotal,
      vsoBruto: calcularVsoBruto(cVendasT, cTotal),
    },
    ofertaTotal,
    vendasTotais,
    vsoMercado: calcularVso(vendasTotais, ofertaTotal),
    vsoBrutoMercado: calcularVsoBruto(sVendasT + cVendasT, sTotal + cTotal),
  };
}
