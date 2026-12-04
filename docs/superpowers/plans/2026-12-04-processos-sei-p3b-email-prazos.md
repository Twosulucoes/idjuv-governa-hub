# Processos SEI, P3b: e-mail diário dos prazos

Data: 04/12/2026. Desenho publicado no planejamento de 07/11 ("P3b: e-mail diário"); o dono respondeu "Sim todas" em
04/12. A P3a (prazos, pop-up, sino e selo) está na `main` desde a PR #220.

## Regra

- Todo dia, o servidor responsável recebe **um** e-mail com os prazos em aberto (ou remarcados) que estão num dos dias
  de aviso do prazo (`avisos_dias`) ou que vencem hoje. Processo encerrado ou cancelado não avisa.
- Só servidor com e-mail no cadastro (o institucional; sem ele, o pessoal) e ativo. Prazo de setor não vai por e-mail
  ("Meu setor" depende da P4); continua no pop-up de quem edita processos.
- O vencido não gera e-mail diário: o pop-up e o sino cuidam dele (e-mail todo dia do mesmo vencido vira ruído).
- Rodar duas vezes no mesmo dia não duplica: quem já tem envio `enviado` hoje em `envios_log` fica de fora.

## Peças (sem migração)

1. `supabase/functions/_shared/token.ts`: `tokenConfere` sai do `transferegov/token.ts` (que passa a reexportar) para
   ser usado pelas rotinas.
2. `supabase/functions/processos-prazos-email/regras.ts` (com teste): dia em Boa Vista, quais prazos avisam, um aviso
   por servidor, assunto e corpo do e-mail (escapado).
3. `supabase/functions/processos-prazos-email/index.ts`: segredo `ROTINAS_TOKEN` em `x-rotina-token`, lê com a service
   role, envia por `_shared/envio`, devolve só contagens; `{ "simular": true }` não envia.
4. `.github/workflows/processos-prazos-email.yml`: 07:00 de Boa Vista e à mão, ambiente `rotinas`.

Verificação: vitest das regras, `deno check` da função, gate.
