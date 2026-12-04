import { describe, expect, it } from "vitest";
import {
  assuntoDoAviso,
  corpoDoAviso,
  diasAte,
  emailDoServidor,
  enderecoDoSistema,
  hojeNoFuso,
  motivoDoAviso,
  type PrazoLido,
  separarAvisos,
} from "./regras.ts";

const HOJE = "2026-12-04";

function prazo(p: Partial<PrazoLido> = {}): PrazoLido {
  return {
    id: "pz1",
    tipo: "vigencia_ata",
    descricao: null,
    data_limite: "2026-12-11",
    avisos_dias: [30, 15, 7, 1],
    situacao: "aberto",
    processo_id: "pr1",
    numero_processo: "00000.000001/2026-01",
    objeto: "Material esportivo",
    etapa: "execucao",
    servidor_id: "sv1",
    servidor_nome: "Maria da Silva",
    email_institucional: "maria@orgao.gov.br",
    email_pessoal: null,
    servidor_ativo: true,
    ...p,
  };
}

describe("datas", () => {
  it("hoje no fuso de Boa Vista (UTC−4)", () => {
    // 03:30 UTC do dia 5 ainda é dia 4 em Boa Vista.
    expect(hojeNoFuso(new Date("2026-12-05T03:30:00Z"))).toBe("2026-12-04");
    expect(hojeNoFuso(new Date("2026-12-05T04:30:00Z"))).toBe("2026-12-05");
  });
  it("dias até a data", () => {
    expect(diasAte("2026-12-04", HOJE)).toBe(0);
    expect(diasAte("2026-12-05", HOJE)).toBe(1);
    expect(diasAte("2027-01-03", HOJE)).toBe(30);
    expect(diasAte("2026-12-01", HOJE)).toBe(-3);
  });
});

describe("motivoDoAviso", () => {
  it("avisa nos dias de aviso e no dia do vencimento", () => {
    expect(motivoDoAviso(prazo({ data_limite: "2026-12-11" }), HOJE)).toBe("aviso"); // 7 dias
    expect(motivoDoAviso(prazo({ data_limite: "2026-12-05" }), HOJE)).toBe("aviso"); // 1 dia
    expect(motivoDoAviso(prazo({ data_limite: "2026-12-04" }), HOJE)).toBe("vence_hoje");
  });
  it("não avisa fora dos dias, depois de vencido, nem prazo encerrado", () => {
    expect(motivoDoAviso(prazo({ data_limite: "2026-12-10" }), HOJE)).toBeNull(); // 6 dias
    expect(motivoDoAviso(prazo({ data_limite: "2026-12-03" }), HOJE)).toBeNull();
    expect(motivoDoAviso(prazo({ situacao: "cumprido", data_limite: HOJE }), HOJE)).toBeNull();
    expect(motivoDoAviso(prazo({ situacao: "cancelado", data_limite: HOJE }), HOJE)).toBeNull();
    expect(motivoDoAviso(prazo({ etapa: "cancelado", data_limite: HOJE }), HOJE)).toBeNull();
  });
  it("remarcado continua avisando; sem avisos cai no de 1 dia", () => {
    expect(motivoDoAviso(prazo({ situacao: "remarcado", data_limite: HOJE }), HOJE)).toBe("vence_hoje");
    expect(motivoDoAviso(prazo({ avisos_dias: null, data_limite: "2026-12-05" }), HOJE)).toBe("aviso");
  });
});

describe("emailDoServidor", () => {
  it("prefere o institucional e ignora inválido", () => {
    expect(emailDoServidor(" a@b.gov.br ", "x@y.com")).toBe("a@b.gov.br");
    expect(emailDoServidor(null, "x@y.com")).toBe("x@y.com");
    expect(emailDoServidor("sem arroba", "")).toBeNull();
    expect(emailDoServidor("a@b.com, c@d.com", null)).toBeNull();
  });
});

describe("separarAvisos", () => {
  const rotulos = { vigencia_ata: "Vigência da ata", proxima_acao: "Próxima ação" };
  it("um e-mail por servidor, do mais urgente ao mais distante", () => {
    const r = separarAvisos(
      [
        prazo({ id: "a", data_limite: "2026-12-11" }),
        prazo({ id: "b", tipo: "proxima_acao", data_limite: HOJE, avisos_dias: [3, 1] }),
        prazo({ id: "c", servidor_id: "sv2", servidor_nome: "João", email_institucional: "joao@orgao.gov.br", data_limite: "2026-12-05" }),
        prazo({ id: "fora", data_limite: "2026-12-10" }),
      ],
      rotulos,
      HOJE,
    );
    expect(r.avisos.map((a) => a.nome)).toEqual(["João", "Maria da Silva"]);
    const maria = r.avisos[1];
    expect(maria.itens.map((i) => i.prazoId)).toEqual(["b", "a"]);
    expect(maria.itens[0].tipoRotulo).toBe("Próxima ação");
    expect(maria.itens[0].motivo).toBe("vence_hoje");
  });
  it("conta os que ficam sem e-mail (setor, sem cadastro ou inativo)", () => {
    const r = separarAvisos(
      [
        prazo({ id: "s", servidor_id: null, data_limite: HOJE }),
        prazo({ id: "e", email_institucional: null, data_limite: HOJE }),
        prazo({ id: "i", servidor_ativo: false, data_limite: HOJE }),
      ],
      rotulos,
      HOJE,
    );
    expect(r.avisos).toHaveLength(0);
    expect(r.semServidor).toBe(1);
    expect(r.semEmail).toBe(2);
  });
});

describe("texto do e-mail", () => {
  it("assunto conta os de hoje e os próximos", () => {
    const base = { prazoId: "", processoId: "", numeroProcesso: "", objeto: "", tipoRotulo: "", descricao: null, dataLimite: HOJE };
    expect(assuntoDoAviso([{ ...base, dias: 0, motivo: "vence_hoje" }])).toBe("Processos: 1 prazo vence hoje");
    expect(assuntoDoAviso([{ ...base, dias: 0, motivo: "vence_hoje" }, { ...base, dias: 7, motivo: "aviso" }]))
      .toBe("Processos: 1 prazo vence hoje e 1 perto do vencimento");
    expect(assuntoDoAviso([{ ...base, dias: 7, motivo: "aviso" }, { ...base, dias: 1, motivo: "aviso" }]))
      .toBe("Processos: 2 prazos perto do vencimento");
  });
  it("endereço do sistema só https", () => {
    expect(enderecoDoSistema("https://app.exemplo.gov.br/")).toBe("https://app.exemplo.gov.br");
    expect(enderecoDoSistema("http://app.exemplo.gov.br")).toBeNull();
    expect(enderecoDoSistema("javascript:alert(1)")).toBeNull();
    expect(enderecoDoSistema(undefined)).toBeNull();
  });
  it("escapa o que veio do cadastro e monta o link da ficha", () => {
    const { avisos } = separarAvisos(
      [prazo({ data_limite: HOJE, objeto: "<script>x</script>", descricao: "Ata \"A\"", servidor_nome: "<b>Ana</b> Lima" })],
      { vigencia_ata: "Vigência da ata" },
      HOJE,
    );
    const html = corpoDoAviso(avisos[0], "https://app.exemplo.gov.br");
    expect(html).not.toContain("<script>");
    expect(html).toContain("&lt;script&gt;");
    expect(html).toContain("&lt;b&gt;Ana&lt;/b&gt;");
    expect(html).toContain('href="https://app.exemplo.gov.br/compras/processos/pr1?aba=prazos"');
    expect(html).toContain("04/12/2026");
    expect(html).toContain("vence hoje");
    expect(corpoDoAviso(avisos[0], null)).not.toContain("href=");
  });
});
