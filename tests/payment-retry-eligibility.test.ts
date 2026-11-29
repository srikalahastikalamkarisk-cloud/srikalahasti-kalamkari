import test from "node:test";
import assert from "node:assert/strict";
import { canRetryRazorpayOrder } from "../src/lib/payments/retry-eligibility";

const order = { id: "order_retry1", amount: 12000, amount_paid: 0, currency: "INR", status: "attempted", attempts: 1 };
const failedPayment = (attempt: number) => ({ id: `pay_retry${attempt}`, order_id: "order_retry1", amount: 12000, currency: "INR", captured: false, status: "failed" });
const input = { expectedOrderId: "order_retry1", expectedAmountPaise: 12000, order, payments: [failedPayment(1)] };

test("allows retry on the existing unpaid order when every provider payment failed", () => {
  assert.equal(canRetryRazorpayOrder(input), true);
  assert.equal(canRetryRazorpayOrder({ ...input, order: { ...order, attempts: 3 }, payments: [failedPayment(1), failedPayment(2), failedPayment(3)] }), true);
});

test("allows recovery when checkout was interrupted before any payment attempt", () => {
  assert.equal(canRetryRazorpayOrder({ ...input, order: { ...order, status: "created", attempts: 0 }, payments: [] }), true);
});

test("rejects retry if any payment is authorized, captured, or pending", () => {
  for (const status of ["authorized", "captured", "created", "pending"]) {
    assert.equal(canRetryRazorpayOrder({ ...input, payments: [{ ...failedPayment(1), status }] }), false);
  }
});

test("rejects malformed or incomplete failed payment evidence", () => {
  for (const payment of [
    { ...failedPayment(1), order_id: "order_other" },
    { ...failedPayment(1), amount: 11999 },
    { ...failedPayment(1), currency: "USD" },
    { ...failedPayment(1), captured: true },
    { ...failedPayment(1), id: "bad" },
  ]) assert.equal(canRetryRazorpayOrder({ ...input, payments: [payment] }), false);
  assert.equal(canRetryRazorpayOrder({ ...input, order: { ...order, attempts: 2 } }), false);
});

test("rejects paid, mismatched, or unknown provider orders", () => {
  for (const candidate of [
    { ...order, status: "paid", amount_paid: 12000 },
    { ...order, amount: 11999 },
    { ...order, currency: "USD" },
    { ...order, id: "order_other" },
    { ...order, status: "attempted", attempts: 0 },
  ]) {
    assert.equal(canRetryRazorpayOrder({ ...input, order: candidate, payments: [] }), false);
  }
});
