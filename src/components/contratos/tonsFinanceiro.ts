/** Tom visual da situação da nota fiscal e da medição do contrato (C3). */

import type { TomStatus } from "@/components/design-system";

export const TOM_NOTA: Record<string, TomStatus> = {
  recebida: "pendente",
  atestada: "andamento",
  liquidada: "destaque",
  paga: "sucesso",
  cancelada: "neutro",
};

export const TOM_MEDICAO: Record<string, TomStatus> = {
  rascunho: "pendente",
  enviada: "andamento",
  aprovada: "sucesso",
  rejeitada: "erro",
  paga: "sucesso",
};
