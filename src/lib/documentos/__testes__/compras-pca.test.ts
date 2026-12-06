import { describe, expect, it } from 'vitest';
import { renderizarDocumento } from '../core/renderizar';
import { relatorioPca } from '../modelos/compras/pca';
import { REGISTRO } from '../registro';
import { emissaoTeste, marcaTeste } from './fixtures';
import { dadosRelatorioPca } from './fixturesPca';
import { lerPdf } from './lerPdf';

const ler = async (doc: Parameters<typeof lerPdf>[0]) => (await lerPdf(doc)).map((p) => p.texto).join(' ').replace(/\s+/g, ' ');

describe('compras-pca', () => {
  it('está no REGISTRO como relatório em paisagem', () => {
    expect(REGISTRO['compras-pca']).toBe(relatorioPca);
    expect(relatorioPca.familia).toBe('relatorio');
    expect(relatorioPca.orientacao).toBe('paisagem');
    expect(relatorioPca.nomeArquivo(dadosRelatorioPca())).toBe('pca-2027.pdf');
  });

  it('imprime identificação, orçamento, resumos, cronograma e itens', async () => {
    const t = await ler(renderizarDocumento(relatorioPca, dadosRelatorioPca(), marcaTeste, emissaoTeste).doc);
    for (const s of ['PLANO DE CONTRATAÇÕES ANUAL 2027', '00000.000099/2026-10', 'Orçamento por ação e fonte', '(R$ 1.000,00)',
      'passam do teto', 'Resumo por fonte de recurso', 'Resumo por setor requisitante', 'Resumo por grupo do catálogo',
      'EQUIPAMENTOS ESPORTIVOS', 'Cronograma por mês', 'Fevereiro', 'Dezembro', 'Bola de futebol de campo 1', 'CATSER 5000',
      'DIESP', 'TOTAL', 'não substitui o ato']) {
      expect(t).toContain(s);
    }
    expect(t).not.toMatch(/undefined|null|NaN/);
  });

  it('sem itens nem teto, e muitos itens em várias páginas', async () => {
    const vazio = { ...dadosRelatorioPca(0), orcamento: [], processoSei: null };
    const t = await ler(renderizarDocumento(relatorioPca, vazio, marcaTeste, emissaoTeste).doc);
    for (const s of ['Nenhum item no PCA.', 'Nenhum teto informado.', 'não informado']) expect(t).toContain(s);
    expect(t).not.toMatch(/undefined|null|NaN/);
    const paginas = await lerPdf(renderizarDocumento(relatorioPca, dadosRelatorioPca(80), marcaTeste, emissaoTeste).doc);
    expect(paginas.length).toBeGreaterThan(2);
  });
});
