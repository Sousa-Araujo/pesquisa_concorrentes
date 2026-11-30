import { describe, expect, it } from "vitest";
import { calcularConsolidado } from "../src/lib/domain/consolidado";
import { calcularDashboard, calcularEstoqueBruto, calcularVso, calcularVsoBruto } from "../src/lib/domain/dashboard";

describe("VSO bruto e estoque bruto", () => {
  it("VSO bruto = vendas do mês ÷ total de unidades; VSO líquido continua sobre estoque + vendas", () => {
    // 300 unidades, estoque 120, vendas 15
    expect(calcularVsoBruto(15, 300)).toBeCloseTo(0.05);
    expect(calcularVso(15, 120)).toBeCloseTo(15 / 135);
    expect(calcularEstoqueBruto(120, 15)).toBe(135);
  });

  it("sem total de unidades no cadastro o VSO bruto fica vazio", () => {
    expect(calcularVsoBruto(15, null)).toBeNull();
    expect(calcularVsoBruto(15, undefined)).toBeNull();
    expect(calcularVsoBruto(15, 0)).toBeNull();
  });

  it("o dashboard calcula bruto e líquido por item e mantém o ranking pelo VSO líquido", () => {
    const { itens } = calcularDashboard([
      { rotulo: "Sousa", proprio: true, estoque: 100, vendas: 15, totalUnidades: 150 },
      { rotulo: "Concorrente A", proprio: false, estoque: 30, vendas: 20, totalUnidades: 100, fonte: "tabela" },
      { rotulo: "Concorrente B", proprio: false, estoque: 50, vendas: 5, mesDados: "2026-10-01" },
    ]);
    const a = itens.find((i) => i.rotulo === "Concorrente A")!;
    expect(a.vsoBruto).toBeCloseTo(0.2);
    expect(a.estoqueBruto).toBe(50);
    expect(a.vso).toBeCloseTo(0.4);
    expect(a.rankingVso).toBe(1);
    expect(a.fonte).toBe("tabela");
    expect(itens.find((i) => i.rotulo === "Sousa")!.vsoBruto).toBeCloseTo(0.1);
    const b = itens.find((i) => i.rotulo === "Concorrente B")!;
    expect(b.vsoBruto).toBeNull();
    expect(b.mesDados).toBe("2026-10-01");
  });

  it("no consolidado o VSO bruto usa só os itens com total de unidades", () => {
    const r = calcularConsolidado({
      sousaEstoque: 100, sousaVendas: 15, sousaTotalUnidades: 150, sousaVendasComTotal: 15,
      concEstoque: 80, concVendas: 25, concTotalUnidades: 100, concVendasComTotal: 20,
    });
    expect(r.sousa.vsoBruto).toBeCloseTo(0.1);
    expect(r.concorrentes.vsoBruto).toBeCloseTo(0.2);
    expect(r.concorrentes.estoqueBruto).toBe(105);
    expect(r.vsoBrutoMercado).toBeCloseTo(35 / 250);
    const sem = calcularConsolidado({ sousaEstoque: 10, sousaVendas: 2, concEstoque: 0, concVendas: 0 });
    expect(sem.sousa.vsoBruto).toBeNull();
    expect(sem.vsoBrutoMercado).toBeNull();
  });
});
