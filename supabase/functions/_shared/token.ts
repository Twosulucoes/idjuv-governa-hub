// Conferência do segredo das rotinas agendadas (GitHub Actions → Edge Function), sem sessão de usuário.
// Sem import do Deno: os testes rodam no vitest.

/** Segredo curto demais não vale: a função fica desligada até alguém configurar um de verdade. */
export const TAMANHO_MINIMO_TOKEN = 32;

/** Compara o token recebido com o configurado sem vazar, pelo tempo, quantos caracteres batem. */
export async function tokenConfere(recebido: string | null, configurado: string | undefined): Promise<boolean> {
  if (!configurado || configurado.length < TAMANHO_MINIMO_TOKEN || !recebido) return false;
  const codificar = (t: string) => crypto.subtle.digest("SHA-256", new TextEncoder().encode(t));
  const [a, b] = await Promise.all([codificar(recebido), codificar(configurado)]);
  const x = new Uint8Array(a);
  const y = new Uint8Array(b);
  let diferenca = 0;
  for (let i = 0; i < x.length; i++) diferenca |= x[i] ^ y[i];
  return diferenca === 0;
}
