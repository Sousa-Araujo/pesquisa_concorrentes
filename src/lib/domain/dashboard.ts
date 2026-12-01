/**
 * Cálculos do Dashboard — seções 28 a 34 da especificação.
 *
 * Métricas IMPLEMENTADAS (as únicas confirmadas):
 *   - Oferta / Estoque total  (seção 29)
 *   - Vendas totais           (seção 30)
 *   - Representatividade       (seção 31)
 *   - VSO individual           (seção 32) = VSO líquido
 *   - VSO bruto                = vendas do mês ÷ total de unidades do cadastro
 *   - Estoque líquido / bruto  = estoque no fim do mês / estoque + vendas do mês
 *   - Ranking de VSO           (seção 33)
 *
 * Métricas EXPLICITAMENTE NÃO implementadas (seção 34 + planilha):
 *   - "VSO consolidado" de 15,71%  -> regra não confirmada
 *   - indicador de 1,50%           -> regra não confirmada
 * Não inventar KPIs. Se a regra for confirmada no futuro, adicionar aqui.
 */

/** Um item comparável do dashboard: o empreendimento próprio ou um concorrente. */
export interface ItemMercado {
  /** Identificador de exibição (ex.: "SOU PLENO HOME II" ou "Mirage Mogi Moderno"). */
  rotulo: string;
  /** true quando é o empreendimento próprio da incorporadora. */
  proprio: boolean;
  estoque: number;
  vendas: number;
  /** Total de unidades (UHs) do projeto, do cadastro; null quando não informado. */
  totalUnidades?: number | null;
  /** De onde veio o dado: "tabela" quando é a tabela importada (Tabelas e espelhos). */
  fonte?: "tabela" | null;
  /** Mês (YYYY-MM-01) do dado quando não é o mês escolhido (mês sem pesquisa). */
  mesDados?: string | null;
}

export interface ItemCalculado extends ItemMercado {
  /** Estoque bruto = estoque no fim do mês + vendas do mês (o que estava à venda no mês). */
  estoqueBruto: number;
  /** VSO bruto = vendas do mês ÷ total de unidades (fração 0..1); null sem total de unidades. */
  vsoBruto: number | null;
  /** estoque_item / estoque_total (fração 0..1). */
  representatividade: number;
  /** VSO líquido: vendas ÷ (estoque + vendas) (fração 0..1); 0 sem estoque nem vendas. */
  vso: number;
  /** posição no ranking de VSO líquido (1 = melhor). */
  rankingVso: number;
}

export interface ResultadoDashboard {
  itens: ItemCalculado[];
  /** Oferta = soma de todos os estoques (próprio + concorrentes). */
  ofertaTotal: number;
  /** Soma de todas as vendas (próprio + concorrentes). */
  vendasTotais: number;
}

/** Oferta / Estoque total — seção 29. */
export function calcularOfertaTotal(itens: ItemMercado[]): number {
  return itens.reduce((acc, i) => acc + i.estoque, 0);
}

/** Vendas totais — seção 30. */
export function calcularVendasTotais(itens: ItemMercado[]): number {
  return itens.reduce((acc, i) => acc + i.vendas, 0);
}

/** Representatividade de um item — seção 31. Fração 0..1. */
export function calcularRepresentatividade(estoqueItem: number, estoqueTotal: number): number {
  if (estoqueTotal <= 0) return 0;
  return estoqueItem / estoqueTotal;
}

/**
 * VSO — regra da Diretoria (confirmada em 2026-10-22): vendas do mês ÷
 * (estoque no fim do mês + vendas do mês), ou seja, sobre o que estava à
 * venda no começo do mês. Fração 0..1; 0 quando não há estoque nem vendas.
 * É a mesma regra do comparativo (calcularGiro em comparativo.ts).
 */
export function calcularVso(vendas: number, estoque: number): number {
  const base = estoque + vendas;
  if (base <= 0) return 0;
  return vendas / base;
}

/**
 * VSO bruto — regra da Diretoria (2026-11-30): vendas do mês ÷ total de
 * unidades do projeto (cadastro). Fração 0..1; null sem total de unidades.
 */
/**
 * Sem dado no mês, vale o último dado de até este número de meses antes da
 * competência (~90 dias; em dezembro, ainda vale o de setembro).
 */
export const MESES_RETROATIVOS = 3;

export function calcularVsoBruto(vendas: number, totalUnidades: number | null | undefined): number | null {
  if (!totalUnidades || totalUnidades <= 0) return null;
  return vendas / totalUnidades;
}

/** Estoque bruto: estoque no fim do mês + vendas do mês (o que estava à venda no mês). */
export function calcularEstoqueBruto(estoque: number, vendas: number): number {
  return estoque + vendas;
}

/**
 * Monta o resultado completo do dashboard para um empreendimento numa
 * competência: representatividade, VSO e ranking de VSO por item.
 *
 * Ranking (seção 33): VSO decrescente; empates recebem a MESMA posição
 * (ranking padrão "1,2,2,4"), critério determinístico e estável.
 */
export function calcularDashboard(itens: ItemMercado[]): ResultadoDashboard {
  const ofertaTotal = calcularOfertaTotal(itens);
  const vendasTotais = calcularVendasTotais(itens);

  // Pré-cálculo de representatividade e VSO.
  const base = itens.map((i) => ({
    ...i,
    representatividade: calcularRepresentatividade(i.estoque, ofertaTotal),
    vso: calcularVso(i.vendas, i.estoque),
    estoqueBruto: calcularEstoqueBruto(i.estoque, i.vendas),
    vsoBruto: calcularVsoBruto(i.vendas, i.totalUnidades),
  }));

  // Ordena por VSO desc para atribuir ranking; empate = mesma posição.
  // Desempate determinístico secundário por rótulo para estabilidade.
  const ordenados = [...base].sort((a, b) => {
    if (b.vso !== a.vso) return b.vso - a.vso;
    return a.rotulo.localeCompare(b.rotulo, "pt-BR");
  });

  const posicaoPorRotulo = new Map<string, number>();
  let posicao = 0;
  let anteriorVso: number | null = null;
  ordenados.forEach((item, idx) => {
    if (anteriorVso === null || item.vso !== anteriorVso) {
      posicao = idx + 1; // ranking padrão: pula posições após empates
      anteriorVso = item.vso;
    }
    posicaoPorRotulo.set(item.rotulo, posicao);
  });

  const itensCalculados: ItemCalculado[] = base.map((i) => ({
    ...i,
    rankingVso: posicaoPorRotulo.get(i.rotulo)!,
  }));

  return { itens: itensCalculados, ofertaTotal, vendasTotais };
}

/** Formata uma fração 0..1 como percentual pt-BR com 2 casas: 0.1364 -> "13,64%". */
export function formatarPercentual(fracao: number): string {
  return (fracao * 100).toLocaleString("pt-BR", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }) + "%";
}
