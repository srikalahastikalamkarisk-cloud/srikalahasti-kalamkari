export type RecoverableProviderOrder = {
  id?: unknown;
  receipt?: unknown;
  amount?: unknown;
  currency?: unknown;
  notes?: unknown;
};

export function matchRecoveryProviderOrder(input: {
  orders: RecoverableProviderOrder[];
  receipt: string;
  internalOrderId: string;
  checkoutKey: string;
  amountPaise: number;
  environment: "TEST" | "LIVE";
}): RecoverableProviderOrder | null {
  const matches = input.orders.filter(order => {
    if (!order.notes || typeof order.notes !== "object" || Array.isArray(order.notes)) return false;
    const notes = order.notes as Record<string, unknown>;
    return typeof order.id === "string" && /^order_[A-Za-z0-9]+$/.test(order.id) &&
      order.receipt === input.receipt &&
      order.amount === input.amountPaise &&
      order.currency === "INR" &&
      notes.internalOrderId === input.internalOrderId &&
      notes.checkoutKey === input.checkoutKey &&
      notes.environment === input.environment;
  });
  return matches.length === 1 ? matches[0] : null;
}
