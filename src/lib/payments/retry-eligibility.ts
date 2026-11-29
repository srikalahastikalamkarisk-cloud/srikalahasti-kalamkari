export type ProviderOrderForRetry = {
  id?: unknown;
  amount?: unknown;
  amount_paid?: unknown;
  currency?: unknown;
  status?: unknown;
  attempts?: unknown;
};

export type ProviderPaymentForRetry = {
  id?: unknown;
  order_id?: unknown;
  amount?: unknown;
  currency?: unknown;
  status?: unknown;
  captured?: unknown;
};

export function canRetryRazorpayOrder(input: {
  expectedOrderId: string;
  expectedAmountPaise: number;
  order: ProviderOrderForRetry;
  payments: ProviderPaymentForRetry[];
}): boolean {
  const { expectedOrderId, expectedAmountPaise, order, payments } = input;
  if (!Number.isSafeInteger(expectedAmountPaise) || expectedAmountPaise <= 0) return false;
  if (
    order.id !== expectedOrderId ||
    order.amount !== expectedAmountPaise ||
    order.amount_paid !== 0 ||
    order.currency !== "INR" ||
    (order.status !== "created" && order.status !== "attempted")
  ) return false;

  if (!Number.isSafeInteger(order.attempts) || order.attempts !== payments.length || payments.length >= 100) return false;
  if (payments.length === 0) return order.status === "created";
  return order.status === "attempted" && payments.every(payment =>
    typeof payment.id === "string" && /^pay_[A-Za-z0-9]+$/.test(payment.id) &&
    payment.order_id === expectedOrderId &&
    payment.amount === expectedAmountPaise &&
    payment.currency === "INR" &&
    payment.captured === false &&
    payment.status === "failed"
  );
}
