import type { Tx } from '../prisma/prisma.service.js';

/** Payments whose money moves through a provider API (refunds must go back the same way). */
export const CARD_PROVIDERS = ['iyzico', 'paytr', 'sipay', 'garanti'] as const;
export const isCardProvider = (p: string | null): p is (typeof CARD_PROVIDERS)[number] =>
  (CARD_PROVIDERS as readonly string[]).includes(p ?? '');

/** Books a refund that has actually happened. Caller holds the payment row lock. */
export async function applyRefund(
  tx: Tx,
  input: { tenantId: string; refundId: string; reference: string | null },
): Promise<void> {
  const refund = await tx.refund.update({
    where: { id: input.refundId },
    data: { status: 'succeeded', completedAt: new Date(), providerRefundId: input.reference },
    select: {
      amountMinor: true,
      payment: { select: { id: true, checkId: true, amountMinor: true, refundedMinor: true } },
    },
  });
  const { payment } = refund;
  const refunded = payment.refundedMinor + refund.amountMinor;
  await tx.payment.update({
    where: { id: payment.id },
    data: {
      refundedMinor: refunded,
      status: refunded >= payment.amountMinor ? 'refunded' : 'partially_refunded',
    },
  });
  await tx.paymentTransaction.create({
    data: {
      tenantId: input.tenantId,
      paymentId: payment.id,
      type: 'refund',
      status: 'succeeded',
      amountMinor: refund.amountMinor,
      providerRef: input.reference,
    },
  });
  await tx.check.update({
    where: { id: payment.checkId },
    data: { refundedMinor: { increment: refund.amountMinor } },
  });
}
