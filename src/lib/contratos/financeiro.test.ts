import { describe, expect, it } from "vitest";
import {
  DIAS_SEM_ATESTO,
  conferirNotaItens,
  diasSemAtesto,
  disponivelItemNaNota,
  ehVolta,
  limiteRecebimentoSemAtesto,
  linhasPlanilhaNotas,
  valorTexto,
  medicoesParaNota,
  notaSemAtesto,
  pendenciasSituacaoNota,
  proximasSituacoesMedicao,
  proximasSituacoesNota,
  referenciaFiplan,
  resumoSaldoContrato,
  saldoItem,
  totaisEmpenhos,
  totaisEmpenhosPorExercicio,
  totaisNotasPorSituacao,
  valorDaMedicao,
  valorItemNota,
} from "./financeiro";

const HOJE = "2026-12-04";

describe("fluxo da nota (igual ao gatilho contrato_conferir_nota)", () => {
  it("anda um passo por vez e cancela antes de paga", () => {
    expect(proximasSituacoesNota("recebida")).toEqual(["atestada", "cancelada"]);
    expect(proximasSituacoesNota("atestada")).toEqual(["liquidada", "recebida", "cancelada"]);
    expect(proximasSituacoesNota("liquidada")).toEqual(["paga", "atestada", "cancelada"]);
  });

  it("paga só volta para liquidada; cancelada não muda", () => {
    expect(proximasSituacoesNota("paga")).toEqual(["liquidada"]);
    expect(proximasSituacoesNota("cancelada")).toEqual([]);
    expect(proximasSituacoesNota("qualquer")).toEqual([]);
  });

  it("recusa pular passo", () => {
    expect(proximasSituacoesNota("recebida")).not.toContain("liquidada");
    expect(proximasSituacoesNota("recebida")).not.toContain("paga");
    expect(proximasSituacoesNota("paga")).not.toContain("cancelada");
  });

  it("sabe quando é volta", () => {
    expect(ehVolta("atestada", "recebida")).toBe(true);
    expect(ehVolta("atestada", "liquidada")).toBe(false);
    expect(ehVolta("liquidada", "cancelada")).toBe(false);
  });
});

describe("pendências da mudança de situação", () => {
  const vazio = {
    empenho_id: null,
    atesto_data: null,
    atesto_documento_sei: null,
    liquidacao_data: null,
    pagamento_data: null,
    ob_numero: null,
    cancelamento_motivo: null,
  };

  it("atesto pede data e documento SEI", () => {
    expect(pendenciasSituacaoNota("atestada", vazio)).toEqual(["Informe a data e o nº do documento SEI do atesto."]);
    expect(pendenciasSituacaoNota("atestada", { ...vazio, atesto_data: HOJE, atesto_documento_sei: " 123 " })).toEqual([]);
  });

  it("liquidar pede empenho e data", () => {
    const atestada = { ...vazio, atesto_data: HOJE, atesto_documento_sei: "123" };
    expect(pendenciasSituacaoNota("liquidada", atestada)).toEqual([
      "Escolha o empenho que paga a nota.",
      "Informe a data da liquidação.",
    ]);
    expect(pendenciasSituacaoNota("liquidada", { ...atestada, empenho_id: "e1", liquidacao_data: HOJE })).toEqual([]);
  });

  it("pagar pede data e OB", () => {
    const liquidada = { ...vazio, atesto_data: HOJE, atesto_documento_sei: "1", empenho_id: "e1", liquidacao_data: HOJE };
    expect(pendenciasSituacaoNota("paga", { ...liquidada, ob_numero: "  " })).toEqual(["Informe a data do pagamento e o nº da OB."]);
    expect(pendenciasSituacaoNota("paga", { ...liquidada, pagamento_data: HOJE, ob_numero: "2026NOB0001" })).toEqual([]);
  });

  it("cancelar pede motivo com 3 letras ou mais", () => {
    expect(pendenciasSituacaoNota("cancelada", { ...vazio, cancelamento_motivo: "ab" })).toEqual(["Escreva o motivo do cancelamento."]);
    expect(pendenciasSituacaoNota("cancelada", { ...vazio, cancelamento_motivo: "nota em duplicidade" })).toEqual([]);
  });
});

describe("selo sem atesto", () => {
  it("só nota recebida conta os dias", () => {
    expect(diasSemAtesto({ situacao: "recebida", data_recebimento: "2026-11-20" }, HOJE)).toBe(14);
    expect(diasSemAtesto({ situacao: "atestada", data_recebimento: "2026-11-01" }, HOJE)).toBeNull();
  });

  it("passa de 10 dias corridos", () => {
    expect(DIAS_SEM_ATESTO).toBe(10);
    expect(notaSemAtesto({ situacao: "recebida", data_recebimento: "2026-11-24" }, HOJE)).toBe(false); // 10 dias
    expect(notaSemAtesto({ situacao: "recebida", data_recebimento: "2026-11-23" }, HOJE)).toBe(true); // 11 dias
    expect(notaSemAtesto({ situacao: "paga", data_recebimento: "2026-01-01" }, HOJE)).toBe(false);
  });

  it("limite da consulta do painel bate com o selo", () => {
    expect(limiteRecebimentoSemAtesto(HOJE)).toBe("2026-11-23");
    expect(limiteRecebimentoSemAtesto("2026-03-05")).toBe("2026-02-22");
  });
});

describe("totais e saldo do contrato", () => {
  const notas = [
    { situacao: "recebida", valor: 100 },
    { situacao: "atestada", valor: "50.5" },
    { situacao: "liquidada", valor: 200 },
    { situacao: "paga", valor: 300.1 },
    { situacao: "cancelada", valor: 999 },
  ];

  it("soma por situação", () => {
    const t = totaisNotasPorSituacao(notas);
    expect(t.recebida).toEqual({ quantidade: 1, valor: 100 });
    expect(t.paga.valor).toBe(300.1);
    expect(t.cancelada.quantidade).toBe(1);
  });

  it("executado = liquidadas + pagas; em andamento = recebidas + atestadas; cancelada fica fora", () => {
    const r = resumoSaldoContrato(1000, notas);
    expect(r).toMatchObject({ valorAtual: 1000, executado: 500.1, emAndamento: 150.5, pago: 300.1, saldo: 499.9 });
    expect(r.percentual).toBe(50);
  });

  it("soma o executado de fora das notas (faturas das passagens) e limita a barra a 100%", () => {
    const r = resumoSaldoContrato("500", [{ situacao: "paga", valor: 400 }], [], 200);
    expect(r.executado).toBe(600);
    expect(r.saldo).toBe(-100);
    expect(r.percentual).toBe(100);
    expect(resumoSaldoContrato(0, []).percentual).toBe(0);
  });

  it("medição aprovada sem nota liquidada ou paga entra no executado (como no banco) sem contar duas vezes", () => {
    const medicoes = [
      { id: "m1", status: "aprovada", valor_aprovado: 100 }, // nota recebida: conta a medição
      { id: "m2", status: "aprovada", valor_aprovado: 200 }, // nota paga: conta a nota
      { id: "m3", status: "rascunho", valor_aprovado: null },
      { id: "m4", status: "paga", valor_aprovado: 50 }, // sem nota
    ];
    const r = resumoSaldoContrato(
      1000,
      [
        { situacao: "recebida", valor: 110, medicao_id: "m1" },
        { situacao: "paga", valor: 210, medicao_id: "m2" },
        { situacao: "atestada", valor: 30, medicao_id: null },
      ],
      medicoes,
    );
    expect(r.executadoMedicoes).toBe(150);
    expect(r.executado).toBe(360);
    expect(r.emAndamento).toBe(30);
    expect(r.saldo).toBe(640);
  });

  it("confere a nota com os itens", () => {
    expect(conferirNotaItens(100, [{ valor: 60 }, { valor: "40" }])).toEqual({ soma: 100, diferenca: 0, confere: true });
    expect(conferirNotaItens(100, [{ valor: 60.33 }]).diferenca).toBe(39.67);
    expect(valorItemNota(3, 10.333)).toBe(31);
  });
});

describe("empenhos", () => {
  const lista = [
    { exercicio: 2025, valor_empenhado: 1000, valor_anulado: 100, valor_liquidado: 800, valor_pago: 800 },
    { exercicio: 2026, valor_empenhado: 500, valor_anulado: 0, valor_liquidado: 300, valor_pago: 100 },
    { exercicio: 2026, valor_empenhado: "250", valor_anulado: null, valor_liquidado: 0, valor_pago: 0 },
  ];

  it("totais gerais: líquido = empenhado − anulado; a pagar = liquidado − pago", () => {
    expect(totaisEmpenhos(lista)).toEqual({ empenhado: 1750, anulado: 100, liquido: 1650, liquidado: 1100, pago: 900, aPagar: 200 });
  });

  it("por exercício, do mais novo para o mais antigo", () => {
    const r = totaisEmpenhosPorExercicio(lista);
    expect(r.map((e) => e.exercicio)).toEqual([2026, 2025]);
    expect(r[0]).toMatchObject({ liquido: 750, liquidado: 300, pago: 100, aPagar: 200 });
    expect(r[1]).toMatchObject({ liquido: 900, aPagar: 0 });
  });

  it("data de referência do FIP 614 é a mais recente", () => {
    expect(referenciaFiplan([{ data_referencia: "2026-11-01" }, { data_referencia: null }, { data_referencia: "2026-11-30" }])).toBe("2026-11-30");
    expect(referenciaFiplan([])).toBeNull();
  });
});

describe("saldo por item", () => {
  it("quantidade − entregue, com os valores", () => {
    expect(saldoItem({ quantidade: 12, quantidade_entregue: 4.5, valor_unitario: 100 })).toEqual({
      quantidade: 12,
      entregue: 4.5,
      saldo: 7.5,
      valorUnitario: 100,
      valorTotal: 1200,
      valorEntregue: 450,
      valorSaldo: 750,
    });
    expect(saldoItem({ quantidade: 1, quantidade_entregue: null, valor_unitario: 10 }).saldo).toBe(1);
  });

  it("ao corrigir a nota, o que ela já cobrava volta ao disponível", () => {
    expect(disponivelItemNaNota({ quantidade: 10, quantidade_entregue: 8, valor_unitario: 1 }, 3)).toBe(5);
  });
});

describe("medições", () => {
  it("fluxo: rascunho → aprovada | rejeitada e de volta", () => {
    expect(proximasSituacoesMedicao("rascunho")).toEqual(["aprovada", "rejeitada"]);
    expect(proximasSituacoesMedicao("aprovada")).toEqual(["rascunho"]);
    expect(proximasSituacoesMedicao(null)).toEqual(["aprovada", "rejeitada"]);
    expect(proximasSituacoesMedicao("paga")).toEqual([]);
  });

  it("valor da medição para a nota", () => {
    expect(valorDaMedicao({ valor_aprovado: 90, valor_medido: 100 })).toBe(90);
    expect(valorDaMedicao({ valor_aprovado: null, valor_medido: 100 })).toBe(100);
  });

  it("só aprovada sem nota (cancelada solta a medição)", () => {
    const medicoes = [
      { id: "m1", status: "aprovada" },
      { id: "m2", status: "aprovada" },
      { id: "m3", status: "rascunho" },
      { id: "m4", status: "aprovada" },
    ];
    const notas = [
      { id: "n1", medicao_id: "m1", situacao: "recebida" },
      { id: "n2", medicao_id: "m4", situacao: "cancelada" },
    ];
    expect(medicoesParaNota(medicoes, notas).map((m) => m.id)).toEqual(["m2", "m4"]);
    expect(medicoesParaNota(medicoes, notas, "n1").map((m) => m.id)).toEqual(["m1", "m2", "m4"]);
  });
});

describe("planilha das notas", () => {
  it("monta as colunas", () => {
    const [linha] = linhasPlanilhaNotas(
      [{
        numero: "123",
        serie: "1",
        data_emissao: "2026-11-01",
        data_recebimento: "2026-11-03",
        valor: 1500,
        situacao: "paga",
        periodo_inicio: null,
        periodo_fim: null,
        empenho_id: "e1",
        atesto_data: "2026-11-05",
        atesto_documento_sei: "999",
        liquidacao_data: "2026-11-10",
        liquidacao_numero: null,
        pagamento_data: "2026-11-15",
        ob_numero: "2026NOB1",
        processo_sei_pagamento: null,
        descricao: null,
      }],
      new Map([["e1", "2026NE0001"]]),
    );
    expect(linha["Nota"]).toBe("123 / 1");
    expect(linha["Situação"]).toBe("Paga");
    expect(linha["Empenho"]).toBe("2026NE0001");
    expect(linha["Pagamento"]).toBe("15/11/2026 · OB 2026NOB1");
  });

  it("empenho fora da lista do usuário aparece como ligado pelas passagens", () => {
    const base = linhasPlanilhaNotas(
      [{
        numero: "1", serie: null, data_emissao: "2026-11-01", data_recebimento: "2026-11-01", valor: 1, situacao: "recebida",
        periodo_inicio: null, periodo_fim: null, empenho_id: "oculto", atesto_data: null, atesto_documento_sei: null,
        liquidacao_data: null, liquidacao_numero: null, pagamento_data: null, ob_numero: null, processo_sei_pagamento: null, descricao: null,
      }],
      new Map(),
    );
    expect(base[0]["Empenho"]).toBe("Empenho ligado pelas passagens");
  });

  it("valor para o campo do formulário", () => {
    expect(valorTexto(1234.5)).toBe("1234,50");
    expect(valorTexto(null)).toBe("");
  });
});
