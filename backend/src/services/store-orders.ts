import { prisma } from "../core/prisma.js";
import { mapAsaasChargeStatus, type AsaasPaymentLike } from "../billing/domain.js";
import { saoPauloDate } from "../billing/domain.js";

function paymentOf(payload: unknown): AsaasPaymentLike | null {
  if (!payload || typeof payload !== "object" || !("payment" in payload)) return null;
  const payment = (payload as { payment?: unknown }).payment;
  if (!payment || typeof payment !== "object" || !("id" in payment)) return null;
  const row = payment as AsaasPaymentLike;
  if (typeof row.id !== "string" || !row.id) return null;
  return row;
}

/** Atualiza pedido da loja quando o webhook do Asaas muda a cobrança. */
export async function syncStoreOrderPayment(payload: unknown) {
  const payment = paymentOf(payload);
  if (!payment) return;
  const order = await prisma.storeOrder.findUnique({
    where: { asaasPaymentId: payment.id },
  });
  if (!order || order.status === "paid") return;
  const status = mapAsaasChargeStatus(payment, saoPauloDate());
  if (status === "received" || status === "confirmed") {
    await prisma.storeOrder.update({
      where: { id: order.id },
      data: {
        status: "paid",
        paidAt: order.paidAt ?? new Date(),
        invoiceUrl: payment.invoiceUrl ?? order.invoiceUrl,
      },
    });
    return;
  }
  if (status === "canceled" || status === "refunded") {
    await prisma.storeOrder.update({
      where: { id: order.id },
      data: { status: "canceled", invoiceUrl: payment.invoiceUrl ?? order.invoiceUrl },
    });
  }
}
