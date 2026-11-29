import { prisma } from "../core/prisma.js";
import { isAsaasPaymentId } from "./month-state.js";

const ORPHAN_NOTE =
  "Cobrança extra no Asaas para este mês. Não foi cancelada automaticamente. Confira antes de estornar ou cancelar.";

export async function recordOrphanPayment(input: {
  asaasPaymentId: string | null | undefined;
  playerId?: string | null;
  referenceMonth?: string | null;
  status?: string | null;
  note?: string;
}) {
  const asaasPaymentId = input.asaasPaymentId?.trim() ?? "";
  if (!asaasPaymentId || !isAsaasPaymentId(asaasPaymentId)) return;
  await prisma.billingOrphanPayment.upsert({
    where: { asaasPaymentId },
    create: {
      asaasPaymentId,
      playerId: input.playerId ?? null,
      referenceMonth: input.referenceMonth ?? null,
      status: input.status ?? null,
      note: input.note?.trim() || ORPHAN_NOTE,
    },
    update: {
      status: input.status ?? undefined,
      referenceMonth: input.referenceMonth ?? undefined,
    },
  });
}

export async function resolveOrphanPayment(asaasPaymentId: string) {
  if (!asaasPaymentId) return;
  await prisma.billingOrphanPayment.updateMany({
    where: { asaasPaymentId, resolvedAt: null },
    data: { resolvedAt: new Date() },
  });
}
