import test from "node:test";
import assert from "node:assert/strict";
import { matchRecoveryProviderOrder } from "../src/lib/payments/match-recovery-order.ts";

const expected = {
  receipt: "SKK-123-ABCDEF",
  internalOrderId: "local-order-1",
  checkoutKey: "123e4567-e89b-42d3-a456-426614174000",
  amountPaise: 12000,
};
const providerOrder = {
  id: "order_remote123",
  receipt: expected.receipt,
  amount: expected.amountPaise,
  currency: "INR",
  notes: { internalOrderId: expected.internalOrderId, checkoutKey: expected.checkoutKey, environment: "LIVE" },
};

test("recovers exactly one provider order with matching receipt, amount and signed checkout context", () => {
  assert.equal(matchRecoveryProviderOrder({ ...expected, orders: [providerOrder] })?.id, providerOrder.id);
});

test("does not attach mismatched or ambiguous provider orders", () => {
  for (const order of [
    { ...providerOrder, amount: 11999 },
    { ...providerOrder, receipt: "other-receipt" },
    { ...providerOrder, notes: { ...providerOrder.notes, checkoutKey: "other-checkout" } },
    { ...providerOrder, notes: { ...providerOrder.notes, internalOrderId: "other-order" } },
    { ...providerOrder, notes: { ...providerOrder.notes, environment: "TEST" } },
  ]) {
    assert.equal(matchRecoveryProviderOrder({ ...expected, orders: [order] }), null);
  }
  assert.equal(matchRecoveryProviderOrder({ ...expected, orders: [providerOrder, providerOrder] }), null);
});
