/**
 * Dados do Comparativo Sousa x concorrentes (dashboard da Diretoria), para
 * um empreendimento Sousa e uma competência:
 *  - concorrentes, preço, entrada, fluxo, área e entrega: da visita do Cliente
 *    Oculto concluída mais recente na competência; sem visita no mês, a mais
 *    recente dos MESES_RETROATIVOS meses anteriores, marcada com o mês (senão, n/i);
 *  - Sousa: só os dados do sistema, nunca a visita: ticket de tabela do
 *    estoque e ticket com desconto (valor de contrato) do CV; desconto %,
 *    parcelas pré e pós-chaves, prazo e entrega do Comitê de vendas aprovado;
 *  - estoque e vendas: dados próprios (vindos do BI do CV ou digitados) e
 *    coletas da Pesquisa no mês (do agente ou da tabela importada, marcada
 *    "Tabela"); sem dado no mês, o último mês com dado, sem limite, marcado;
 *  - VSO líquido = vendas ÷ (estoque + vendas); VSO bruto = vendas ÷ total
 *    de unidades do cadastro; estoque bruto = estoque + vendas;
 *  - atendimento: nota geral calibrada da última visita feita (até o fim da
 *    competência, sem limite), da Sousa e de cada concorrente.
 * Visitas antigas, de antes da ligação com o cadastro, são reconhecidas pelo
 * nome do empreendimento/concorrente.
 */
import { db } from "@/lib/db/pool";
import { condicaoDoComite } from "@/lib/data/comite";
import { aplicarComite, type CondicaoComite } from "@/lib/domain/comite";
import { calcularEstoqueBruto, calcularVsoBruto, MESES_RETROATIVOS } from "@/lib/domain/dashboard";
import {
  calcularGiro, calcularPreco, lerEntrega, lerParcelas, mesesAteEntrega, nomeComparavel, resumoAtendimento,
  rotuloEntrega, type Giro, type Preco,
} from "@/lib/domain/comparativo";

export interface ColunaComparativo {
  nome: string;
  construtora: string | null;
  proprio: boolean;
  visita: { id: string; data: string | null } | null;
  /** Mês (YYYY-MM-01) da visita, quando é de um mês anterior ao escolhido. */
  mesVisita: string | null;
  /** Última visita feita (base do atendimento), com o mês quando é anterior ao escolhido. */
  visitaAtendimento: { id: string; data: string | null; mes: string | null } | null;
  preco: Preco;
  parcelasPre: number | null;
  parcelasPos: number | null;
  prazoEntregaMeses: number | null;
  entrega: string | null;
  areaM2: number | null;
  estoque: number | null;
  vendas: number | null;
  /** Mês (YYYY-MM-01) de onde vieram estoque e vendas, quando não é o mês escolhido. */
  mesDados: string | null;
  /** VSO líquido: vendas ÷ (estoque + vendas). */
  vso: number | null;
  /** VSO bruto: vendas ÷ total de unidades do cadastro. */
  vsoBruto: number | null;
  /** Estoque + vendas do mês. */
  estoqueBruto: number | null;
  /** Total de unidades (UHs) do projeto, do cadastro. */
  totalUnidades: number | null;
  /** "tabela" quando estoque e vendas vieram da tabela importada. */
  fonte: "tabela" | null;
  mesesZerar: number | null;
  giro: Giro;
  notaGeral: number | null;
  resumo: string | null;
  /** Vigência do Comitê de vendas de onde vieram desconto, parcelas, prazo e entrega (só a coluna da Sousa). */
  comite: { vigenciaInicio: string; vigenciaFim: string } | null;
  /** Link do Google Maps do concorrente (a coluna da Sousa não tem). */
  linkMaps: string | null;
}

export interface Comparativo {
  empreendimento: string;
  colunas: ColunaComparativo[];
}

const GRAVIDADE = { critica: 4, alta: 3, moderada: 2, baixa: 1 } as Record<string, number>;

/** "AAAA-MM-01" menos n meses. */
function mesesAntes(mesAno: string, n: number): string {
  const [a, m] = mesAno.split("-").map(Number);
  const d = new Date(Date.UTC(a, m - 1 - n, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}-01`;
}

export async function montarComparativo(idEmpreendimento: number, mesAno: string): Promise<Comparativo | null> {
  const pool = db();
  const { rows: [emp] } = await pool.query<{ empreendimento: string; total_unidades: number | null }>(
    `select empreendimento, total_unidades from empreendimentos where id_empreendimento = $1`, [idEmpreendimento],
  );
  if (!emp) return null;

  const [{ rows: concorrentes }, { rows: [proprio] }, { rows: coletas }, { rows: visitas }, comiteSousa] = await Promise.all([
    pool.query<{ id_concorrente: number; concorrente: string; link_maps: string | null; total_unidades: number | null }>(
      `select id_concorrente, concorrente, link_maps, total_unidades from concorrentes
        where id_empreendimento = $1 and ativo order by concorrente`, [idEmpreendimento]),
    // Sem dado no mês escolhido, usa o último mês anterior com dado (sem limite) e mostra qual.
    pool.query<{ estoque: number; vendas: number; ticket_tabela_centavos: string | null; ticket_desconto_centavos: string | null; mes: string }>(
      `select estoque, vendas, ticket_tabela_centavos, ticket_desconto_centavos, to_char(mes_ano, 'YYYY-MM-DD') as mes
         from dados_proprios_mensais where id_empreendimento = $1 and mes_ano <= $2
        order by mes_ano desc limit 1`,
      [idEmpreendimento, mesAno]),
    pool.query<{ id_concorrente: number; estoque: number; vendas: number; mes: string; origem: string }>(
      `select distinct on (cm.id_concorrente) cm.id_concorrente, cm.estoque, cm.vendas, to_char(cm.mes_ano, 'YYYY-MM-DD') as mes, cm.origem
         from coletas_mensais cm
         join concorrentes c on c.id_concorrente = cm.id_concorrente
        where c.id_empreendimento = $1 and cm.mes_ano <= $2
        order by cm.id_concorrente, cm.mes_ano desc`, [idEmpreendimento, mesAno]),
    // Visitas concluídas até o fim da competência (data da visita; sem ela, a da conclusão), a mais
    // recente primeiro. O quadro só usa a dos últimos 3 meses; o atendimento, a última que houver.
    pool.query(
      `select id, tipo_empreendimento, id_empreendimento, id_concorrente, empreendimento_texto, construtora_texto,
              to_char(data_visita, 'YYYY-MM-DD') as data_visita, valor_unidade_centavos, valor_ato_centavos,
              desconto_tipo, desconto_valor_centavos, desconto_percentual, area_unidade_m2,
              qtd_pre_chaves, qtd_pos_chaves, previsao_entrega,
              to_char(date_trunc('month', coalesce(data_visita, (concluida_em at time zone 'America/Sao_Paulo')::date)), 'YYYY-MM-DD') as mes_visita
         from co_avaliacoes
        where status = 'Concluída' and not excluida and not coalesce(somente_previa, false)
          and coalesce(data_visita, (concluida_em at time zone 'America/Sao_Paulo')::date) < ($1::date + interval '1 month')
        order by data_visita desc nulls last, concluida_em desc`, [mesAno]),
    condicaoDoComite(idEmpreendimento, mesAno),
  ]);

  const nomeEmp = nomeComparavel(emp.empreendimento);
  const visitaSousa = visitas.find((v) => v.tipo_empreendimento === "sousa"
    && (v.id_empreendimento === idEmpreendimento || (!v.id_empreendimento && nomeComparavel(v.empreendimento_texto) === nomeEmp)));
  const visitaDe = (c: { id_concorrente: number; concorrente: string }) => visitas.find((v) => v.tipo_empreendimento === "concorrente"
    && (v.id_concorrente === c.id_concorrente || (!v.id_concorrente && nomeComparavel(v.empreendimento_texto) === nomeComparavel(c.concorrente))));
  // No quadro, a visita do concorrente só vale se for dos últimos MESES_RETROATIVOS meses.
  const inicioJanela = mesesAntes(mesAno, MESES_RETROATIVOS);
  const naJanela = (v: Record<string, unknown> | undefined) => (v && String(v.mes_visita) >= inicioJanela ? v : undefined);

  const usadas = [visitaSousa, ...concorrentes.map(visitaDe)].filter(Boolean).map((v) => v!.id as string);
  const { rows: pilares } = usadas.length
    ? await pool.query(`select avaliacao_id, pilar_key, avaliado, nota_calibrada from co_pilares where avaliacao_id = any($1)`, [usadas])
    : { rows: [] as Record<string, unknown>[] };
  const { rows: gaps } = usadas.length
    ? await pool.query(`select avaliacao_id, gap, gravidade from co_gaps where avaliacao_id = any($1)`, [usadas])
    : { rows: [] as Record<string, unknown>[] };

  function coluna(
    nome: string, proprio: boolean, v: Record<string, unknown> | undefined, va: Record<string, unknown> | undefined,
    estoque: number | null, vendas: number | null,
    mesDados: string | null, totalUnidades: number | null, fonte: "tabela" | null,
    precoCV?: { tabela: number | null; desconto: number | null }, comite?: CondicaoComite | null,
  ): ColunaComparativo {
    let preco = calcularPreco({
      valorTabelaCentavos: v?.valor_unidade_centavos ? Number(v.valor_unidade_centavos) : null,
      descontoTipo: (v?.desconto_tipo as "valor" | "percentual" | null) ?? null,
      descontoValorCentavos: v?.desconto_valor_centavos ? Number(v.desconto_valor_centavos) : null,
      descontoPercentual: v?.desconto_percentual !== null && v?.desconto_percentual !== undefined ? Number(v.desconto_percentual) : null,
      valorAtoCentavos: v?.valor_ato_centavos ? Number(v.valor_ato_centavos) : null,
      areaM2: v?.area_unidade_m2 ? Number(v.area_unidade_m2) : null,
    });
    if (precoCV && (precoCV.tabela || precoCV.desconto)) {
      // Preços do CV (em reais): tabela do estoque e ticket líquido das vendas do mês.
      const tabela = precoCV.tabela ?? preco.valorTabela;
      const liquido = precoCV.desconto ?? tabela;
      const area = v?.area_unidade_m2 ? Number(v.area_unidade_m2) : null;
      const desconto = tabela !== null && liquido !== null && tabela > liquido ? tabela - liquido : null;
      preco = {
        ...preco,
        valorTabela: tabela,
        ticketLiquido: liquido,
        porM2: liquido !== null && area ? liquido / area : null,
        descontoReais: desconto,
        descontoPct: desconto !== null && tabela ? desconto / tabela : null,
        atoPct: preco.ato !== null && liquido ? preco.ato / liquido : preco.atoPct,
      };
    }
    const entrega = lerEntrega(v?.previsao_entrega as string | null);
    // Onde o comitê traz o dado, ele vale; no resto fica o da visita/CV.
    const ind = aplicarComite({
      descontoPct: preco.descontoPct,
      parcelasPre: lerParcelas(v?.qtd_pre_chaves as string | null),
      parcelasPos: lerParcelas(v?.qtd_pos_chaves as string | null),
      prazoEntregaMeses: mesesAteEntrega(mesAno, entrega),
      entrega: rotuloEntrega(entrega),
    }, comite ?? null, mesAno);
    preco = { ...preco, descontoPct: ind.descontoPct };
    const giro = calcularGiro(estoque, vendas);
    const meus = va ? pilares.filter((p) => p.avaliacao_id === va.id && p.avaliado) : [];
    const notas = meus.map((p) => (p.nota_calibrada === null ? null : Number(p.nota_calibrada)));
    const validas = notas.filter((n): n is number => n !== null);
    const gap = va ? gaps.filter((g) => g.avaliacao_id === va.id)
      .sort((a, b) => (GRAVIDADE[String(b.gravidade)] ?? 0) - (GRAVIDADE[String(a.gravidade)] ?? 0))[0] : undefined;
    return {
      nome,
      construtora: (v?.construtora_texto as string | null) ?? null,
      proprio,
      visita: v ? { id: String(v.id), data: (v.data_visita as string | null) ?? null } : null,
      mesVisita: v && v.mes_visita && v.mes_visita !== mesAno ? String(v.mes_visita) : null,
      visitaAtendimento: va ? {
        id: String(va.id),
        data: (va.data_visita as string | null) ?? null,
        mes: va.mes_visita && va.mes_visita !== mesAno ? String(va.mes_visita) : null,
      } : null,
      preco,
      parcelasPre: ind.parcelasPre,
      parcelasPos: ind.parcelasPos,
      prazoEntregaMeses: ind.prazoEntregaMeses,
      entrega: ind.entrega,
      areaM2: v?.area_unidade_m2 ? Number(v.area_unidade_m2) : null,
      estoque,
      vendas,
      mesDados: mesDados && mesDados !== mesAno ? mesDados : null,
      vso: giro.vso,
      vsoBruto: vendas !== null ? calcularVsoBruto(vendas, totalUnidades) : null,
      estoqueBruto: estoque !== null && vendas !== null ? calcularEstoqueBruto(estoque, vendas) : null,
      totalUnidades,
      fonte,
      mesesZerar: giro.mesesZerar,
      giro: giro.giro,
      notaGeral: validas.length ? validas.reduce((a, b) => a + b, 0) / validas.length : null,
      resumo: va && validas.length
        ? resumoAtendimento(meus.map((p) => ({ key: String(p.pilar_key), nota: p.nota_calibrada === null ? null : Number(p.nota_calibrada) })),
          gap ? String(gap.gap) : null)
        : null,
      comite: comite ? { vigenciaInicio: comite.vigenciaInicio, vigenciaFim: comite.vigenciaFim } : null,
      linkMaps: null,
    };
  }

  const colunas = [
    // Sousa: nada da visita no quadro (só CV e comitê); a visita entra só no atendimento.
    coluna(emp.empreendimento, true, undefined, visitaSousa, proprio?.estoque ?? null, proprio?.vendas ?? null, proprio?.mes ?? null,
      emp.total_unidades, null, {
      tabela: proprio?.ticket_tabela_centavos ? Number(proprio.ticket_tabela_centavos) / 100 : null,
      desconto: proprio?.ticket_desconto_centavos ? Number(proprio.ticket_desconto_centavos) / 100 : null,
    }, comiteSousa),
    ...concorrentes.map((c) => {
      const col = coletas.find((x) => x.id_concorrente === c.id_concorrente);
      return {
        ...coluna(c.concorrente, false, naJanela(visitaDe(c)), visitaDe(c), col?.estoque ?? null, col?.vendas ?? null, col?.mes ?? null,
          c.total_unidades, col?.origem === "tabela" ? "tabela" : null),
        linkMaps: c.link_maps,
      };
    }),
  ];
  return { empreendimento: emp.empreendimento, colunas };
}
