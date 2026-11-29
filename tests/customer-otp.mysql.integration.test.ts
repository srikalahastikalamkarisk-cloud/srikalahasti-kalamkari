import { AsyncLocalStorage } from "node:async_hooks";
import test, { after, before } from "node:test";
import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { PrismaClient } from "../src/generated/prisma/client";
import { PrismaMariaDb } from "@prisma/adapter-mariadb";
import type { NextRequest } from "next/server";
import { hash } from "bcryptjs";
import { decodeJwt, SignJWT } from "jose";
import { msg91ConsumedTokenHash, msg91PendingRequestHash } from "../src/lib/customer-otp-core";
import { CUSTOMER_SESSION_TTL_SECONDS } from "../src/lib/customer-auth-core";
import { canRetryRazorpayOrder } from "../src/lib/payments/retry-eligibility";
import { recoveryStatusFromOrder } from "../src/lib/payments/recovery-status";

Object.defineProperty(globalThis, "AsyncLocalStorage", { value: AsyncLocalStorage, configurable: true });

const urlValue = process.env.CUSTOMER_OTP_TEST_DATABASE_URL;
if (!urlValue) {
  // Keep the file loadable in the ordinary regression suite; no database code is reached without an explicit test URL.
  test("OTP DB suite skipped without explicit isolated database", { skip: "Set CUSTOMER_OTP_TEST_DATABASE_URL to the isolated skk_otp_baseline_verification schema." }, () => {});
}
const guardedUrl = urlValue ?? "mysql://root@127.0.0.1:33318/skk_otp_mariadb114_verified_test";
const testUrl = new URL(guardedUrl);
if (testUrl.hostname !== "127.0.0.1" || testUrl.port !== "33318" || testUrl.pathname !== "/skk_otp_mariadb114_verified_test") {
  throw new Error("Refusing to run OTP DB tests: connection must target 127.0.0.1:33318/skk_otp_mariadb114_verified_test.");
}
const adapter = new PrismaMariaDb({ host: testUrl.hostname, port: Number(testUrl.port), user: decodeURIComponent(testUrl.username), password: decodeURIComponent(testUrl.password), database: testUrl.pathname.slice(1), connectionLimit: 5, allowPublicKeyRetrieval: true });
const db = new PrismaClient({ adapter });
let appPrisma: PrismaClient | undefined;
const ids: string[] = [];
const adminIds: string[] = [];
const otpTokenHashes: string[] = [];
const email = () => `otp-test-${randomUUID()}@example.invalid`;
const originalEnv = new Map<string, string | undefined>();
const env = (name: string, value: string) => {
  if (!originalEnv.has(name)) originalEnv.set(name, process.env[name]);
  process.env[name] = value;
};

env("DATABASE_URL", urlValue!);
env("NODE_ENV", "test");
env("APP_BASE_URL", "http://localhost:3000");
env("CUSTOMER_SESSION_SECRET", "customer-otp-tests-secret-at-least-thirty-two-chars");
env("ADMIN_SESSION_SECRET", "admin-otp-tests-secret-at-least-thirty-two-chars");
env("CUSTOMER_OTP_ENABLED", "true");
env("MSG91_AUTH_KEY", "mock-server-authkey");
env("MSG91_WIDGET_ID", "mock-widget-id");
env("CUSTOMER_OTP_MAX_DAILY_SENDS", "100");
const oldFetch = globalThis.fetch;
let mockProviderMobile = "919876543210";
let mockProviderAccessToken = "mock-provider-access-token-123456789";
let mockProviderTokenByRequest = false;
let mockProviderFailure = false;
let mockProviderVerifyCalls = 0;
const mockEmailDeliveries: Record<string, unknown>[] = [];
globalThis.fetch = async (input, init) => {
  const url = new URL(String(input));
  if (url.hostname === "api.resend.com" && url.pathname === "/emails") {
    mockEmailDeliveries.push(JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>);
    return Response.json({ id: `mock-email-${randomUUID()}` });
  }
  if (url.hostname !== "control.msg91.com" && url.hostname !== "api.msg91.com") throw new Error("Unexpected network access in OTP tests");
  const payload = JSON.parse(String(init?.body ?? "{}")) as Record<string, string>;
  if (url.pathname === "/api/v5/widget/verifyOtp") { mockProviderVerifyCalls += 1; return Response.json({ type: mockProviderFailure || payload.otp === "000000" ? "error" : "success", message: mockProviderTokenByRequest ? `mock-provider-access-token-${payload.reqId}` : mockProviderAccessToken }); }
  if (url.pathname === "/api/v5/widget/verifyAccessToken") return Response.json({ type: "success", message: mockProviderMobile });
  if (url.pathname === "/api/v5/widget/retryOtp") return Response.json({ type: "success", message: "retry send successfully" });
  if (url.pathname === "/api/v5/widget/sendOtp") return Response.json({ type: "success", message: `mock-request-${randomUUID()}` });
  if (url.pathname === "/api/v5/report/analytics/p/widget") return Response.json({ data: [], total: { sms: 0, verified: 0, tokenVerified: 0 } });
  throw new Error("Unexpected MSG91 endpoint in test");
};
let requestHarness: Promise<{ createRequestStoreForAPI: typeof import("next/dist/server/async-storage/request-store").createRequestStoreForAPI; workUnitAsyncStorage: typeof import("next/dist/server/app-render/work-unit-async-storage.external").workUnitAsyncStorage; workAsyncStorage: typeof import("next/dist/server/app-render/work-async-storage.external").workAsyncStorage; createWorkStore: typeof import("next/dist/server/async-storage/work-store").createWorkStore }> | undefined;

async function invoke(handler: (request: NextRequest) => Promise<Response>, path: string, options: { method?: string; body?: unknown; cookie?: string } = {}) {
  const url = `http://localhost:3000${path}`;
  const headers = new Headers({ origin: "http://localhost:3000", ...(options.body === undefined ? {} : { "content-type": "application/json" }) });
  if (options.cookie) headers.set("cookie", options.cookie);
  const { NextRequest: NextRequestConstructor } = await import("next/server");
  const request = new NextRequestConstructor(url, { method: options.method ?? (options.body === undefined ? "GET" : "POST"), headers, ...(options.body === undefined ? {} : { body: JSON.stringify(options.body) }) });
  requestHarness ??= Promise.all([import("next/dist/server/async-storage/request-store"), import("next/dist/server/app-render/work-unit-async-storage.external"), import("next/dist/server/app-render/work-async-storage.external"), import("next/dist/server/async-storage/work-store")]).then(([requestStore, workUnit, work, workStore]) => ({ createRequestStoreForAPI: requestStore.createRequestStoreForAPI, workUnitAsyncStorage: workUnit.workUnitAsyncStorage, workAsyncStorage: work.workAsyncStorage, createWorkStore: workStore.createWorkStore }));
  const { createRequestStoreForAPI, workUnitAsyncStorage, workAsyncStorage, createWorkStore } = await requestHarness;
  const requestStore = createRequestStoreForAPI(request, new URL(url), { tags: [], expirationsByCacheKind: new Map() }, undefined, undefined, undefined);
  const workStore = createWorkStore({ page: path, renderOpts: { cacheLifeProfiles: { default: { stale: 300, revalidate: 900, expire: 31536000 } }, staticPageGenerationTimeout: 0, cacheComponents: false, validationLevel: "warning", waitUntil: undefined, onClose: () => {}, onAfterTaskError: undefined, experimental: { isRoutePPREnabled: false, authInterrupts: false, useCacheTimeout: 0, durableUseCacheEntries: false } }, buildId: "otp-test", deploymentId: "otp-test", previouslyRevalidatedTags: [] });
  return workAsyncStorage.run(workStore, () => workUnitAsyncStorage.run(requestStore, () => handler(request)));
}

before(async () => {
  if (!urlValue) return;
  await db.$connect();
  const actual = await db.$queryRaw<Array<{ port: number; datadir: string; databaseName: string }>>`SELECT @@port AS port, @@datadir AS datadir, DATABASE() AS databaseName`;
  assert.equal(Number(actual[0].port), 33318);
  assert.equal(actual[0].databaseName, "skk_otp_mariadb114_verified_test");
  assert.match(actual[0].datadir, /skk-otp-mariadb114/);
  const isolatedTestLimitKeys = [
    `customer:otp-global-daily:${createHash("sha256").update(new Date().toISOString().slice(0, 10)).digest("hex")}`,
    `customer:otp-send-aggregate:${createHash("sha256").update("all").digest("hex")}`,
    `customer:otp-resend-aggregate:${createHash("sha256").update("all").digest("hex")}`,
    `customer:otp-client-failure-aggregate:${createHash("sha256").update("all").digest("hex")}`,
    `customer:otp-verify-aggregate:${createHash("sha256").update("all").digest("hex")}`,
    `customer:login-ip:${createHash("sha256").update("unknown").digest("hex")}`,
  ];
  await db.paymentRateLimit.deleteMany({ where: { key: { in: isolatedTestLimitKeys } } });
  await db.storeSettings.upsert({ where: { id: "primary" }, create: { id: "primary", customerOtpEnabled: true }, update: { customerOtpEnabled: true } });
});

after(async () => {
  if (!urlValue) return;
  if (ids.length) {
    const customers = await db.customer.findMany({ where: { id: { in: ids } }, select: { email: true } });
    const emails = customers.flatMap(row => row.email ? [row.email] : []);
    const orders = await db.order.findMany({ where: { OR: [{ customerId: { in: ids } }, ...(emails.length ? [{ customerEmail: { in: emails } }] : [])] }, select: { id: true } });
    const orderIds = orders.map(row => row.id);
    if (orderIds.length) await db.orderItem.deleteMany({ where: { orderId: { in: orderIds } } });
    if (orderIds.length) await db.paymentAttempt.deleteMany({ where: { orderId: { in: orderIds } } });
    if (orderIds.length) await db.order.deleteMany({ where: { id: { in: orderIds } } });
    await db.customerAddress.deleteMany({ where: { customerId: { in: ids } } });
    await db.customerVerificationToken.deleteMany({ where: { customerId: { in: ids } } });
    await db.customerPasswordResetToken.deleteMany({ where: { customerId: { in: ids } } });
    await db.customer.deleteMany({ where: { id: { in: ids } } });
  }
  if (adminIds.length) await db.adminUser.deleteMany({ where: { id: { in: adminIds } } });
  await db.customerOtpActivity.deleteMany({ where: { category: { startsWith: "otp-test-" } } });
  await db.customerOtpAccessToken.deleteMany({ where: { tokenHash: { startsWith: "otp-test-" } } });
  if (otpTokenHashes.length) await db.customerOtpAccessToken.deleteMany({ where: { tokenHash: { in: otpTokenHashes } } });
  await appPrisma?.$disconnect();
  await db.$disconnect();
  globalThis.fetch = oldFetch;
  for (const [name, value] of originalEnv) {
    if (value === undefined) delete process.env[name]; else process.env[name] = value;
  }
});

async function makeCustomer(overrides: { normalizedPhone?: string | null; email?: string; emailVerified?: boolean } = {}) {
  const id = `otp-test-${randomUUID()}`;
  ids.push(id);
  return db.customer.create({ data: {
    id, name: "OTP Integration Customer", email: overrides.email ?? email(), phone: null,
    normalizedPhone: overrides.normalizedPhone ?? null,
    mobileVerifiedAt: overrides.normalizedPhone ? new Date() : null,
    passwordHash: "$2a$10$integrationfixturehashplaceholder000000000000000000000000000",
    emailVerifiedAt: overrides.emailVerified ? new Date() : null,
  } });
}

test("OTP schema preserves customer, address, order, and order-item records while adding verified mobile", { skip: !urlValue }, async () => {
  const customer = await makeCustomer({ emailVerified: true });
  const address = await db.customerAddress.create({ data: { customerId: customer.id, name: customer.name, phone: "+919876543210", address: "12 Test Road", city: "Chennai", state: "Tamil Nadu", pincode: "600001" } });
  const order = await db.order.create({ data: {
    id: `otp-test-order-${randomUUID()}`, orderNumber: `OTPTEST-${randomUUID()}`, customerName: customer.name, customerEmail: customer.email!, customerId: null, customerPhone: "+919876543210",
    address: "12 Test Road", city: "Chennai", state: "Tamil Nadu", pincode: "600001", subtotal: "100.00", totalAmount: "100.00",
    items: { create: [{ productId: "historical-product-id", productName: "Historical variant order item", quantity: 1, unitPrice: "100.00", totalPrice: "100.00", variantSnapshot: { label: "Indigo · Medium" } }] },
  } });
  await db.$executeRawUnsafe("UPDATE `Order` AS o INNER JOIN `Customer` AS c ON c.`email` = o.`customerEmail` SET o.`customerId` = c.`id` WHERE o.`customerId` IS NULL");
  const updated = await db.customer.update({ where: { id: customer.id }, data: { phone: "+919876543210", normalizedPhone: "919876543210", mobileVerifiedAt: new Date() } });
  const [persistedAddress, persistedOrder] = await Promise.all([
    db.customerAddress.findUnique({ where: { id: address.id } }),
    db.order.findUnique({ where: { id: order.id }, include: { items: true } }),
  ]);
  assert.equal(updated.normalizedPhone, "919876543210");
  assert.equal(persistedAddress?.customerId, customer.id);
  assert.equal(persistedOrder?.customerEmail, customer.email);
  assert.deepEqual(persistedOrder?.items[0].variantSnapshot, { label: "Indigo · Medium" });
});

test("provider-confirmed failed payment unlocks retry before webhook delivery without changing paid or inventory state", { skip: !urlValue }, async () => {
  const customer = await makeCustomer({ normalizedPhone: `91${Math.floor(6000000000 + Math.random() * 3999999999)}` });
  const order = await db.order.create({ data: {
    id: `otp-test-payment-recovery-${randomUUID()}`,
    orderNumber: `OTPTEST-${randomUUID()}`,
    checkoutKey: randomUUID(),
    customerId: customer.id,
    customerName: customer.name,
    customerEmail: "receipt@example.invalid",
    customerPhone: "+919999999999",
    address: "12 Payment Recovery Road",
    city: "Chennai",
    state: "Tamil Nadu",
    pincode: "600001",
    subtotal: "120.00",
    shippingAmount: "0.00",
    totalAmount: "120.00",
    currency: "INR",
    orderStatus: "PENDING",
    paymentStatus: "UNPAID",
    paymentMethod: "RAZORPAY",
    items: { create: [{ productId: "recovery-test-product", productName: "Recovery Test Item", quantity: 1, unitPrice: "120.00", totalPrice: "120.00" }] },
  } });
  const razorpayOrderId = `order_${randomUUID().replaceAll("-", "")}`;
  const attempt = await db.paymentAttempt.create({ data: { orderId: order.id, razorpayOrderId, amountPaise: 12000, currency: "INR", status: "CREATED" } });
  const providerOrder = { id: razorpayOrderId, amount: 12000, amount_paid: 0, currency: "INR", status: "attempted", attempts: 2 };
  const providerPayments = [1, 2].map(index => ({ id: `pay_retry${index}`, order_id: razorpayOrderId, amount: 12000, currency: "INR", captured: false, status: "failed" }));
  const retryAllowed = canRetryRazorpayOrder({ expectedOrderId: razorpayOrderId, expectedAmountPaise: 12000, order: providerOrder, payments: providerPayments });
  const result = recoveryStatusFromOrder({ orderNumber: order.orderNumber, orderStatus: "PENDING", paymentStatus: "UNPAID", paymentAttempts: [{ status: attempt.status }] }, retryAllowed, false);
  assert.equal(result.status, "FAILED");
  assert.equal(result.retryAllowed, true);
  assert.equal((await db.order.findUnique({ where: { id: order.id } }))?.paymentStatus, "UNPAID");
  assert.equal((await db.order.findUnique({ where: { id: order.id } }))?.inventoryStatus, "PENDING");
  assert.equal((await db.paymentAttempt.findUnique({ where: { id: attempt.id } }))?.status, "CREATED");
  const authorized = recoveryStatusFromOrder({ orderStatus: "PENDING", paymentStatus: "UNPAID", paymentAttempts: [{ status: "CREATED" }] }, canRetryRazorpayOrder({ expectedOrderId: razorpayOrderId, expectedAmountPaise: 12000, order: providerOrder, payments: [{ ...providerPayments[0], status: "authorized" }] }));
  assert.equal(authorized.status, "PENDING");
  assert.equal(authorized.retryAllowed, false);
});

test("unique mobile identities reject duplicate links and concurrent registrations", { skip: !urlValue }, async () => {
  const mobile = `91${Math.floor(6000000000 + Math.random() * 3999999999)}`;
  const first = await makeCustomer({ normalizedPhone: mobile });
  const duplicate = await db.customer.create({ data: { id: `otp-test-${randomUUID()}`, name: "Duplicate", email: email(), passwordHash: "fixture", phone: `+${mobile}`, normalizedPhone: mobile, mobileVerifiedAt: new Date() } }).then(value => value, error => error);
  assert.equal(duplicate.code, "P2002");
  const concurrentMobile = `91${Math.floor(6000000000 + Math.random() * 3999999999)}`;
  const outcomes = await Promise.allSettled([0, 1].map(() => db.customer.create({ data: { id: `otp-test-${randomUUID()}`, name: "Concurrent", email: email(), passwordHash: "fixture", normalizedPhone: concurrentMobile, mobileVerifiedAt: new Date() } })));
  const created = outcomes.filter(result => result.status === "fulfilled");
  const rejected = outcomes.filter(result => result.status === "rejected");
  created.forEach(result => { if (result.status === "fulfilled") ids.push(result.value.id); });
  assert.equal(created.length, 1);
  assert.equal(rejected.length, 1);
  assert.equal((rejected[0] as PromiseRejectedResult).reason.code, "P2002");
  assert.equal(first.normalizedPhone, mobile);
});

test("email uniqueness rejects duplicate identities and does not merge customers", { skip: !urlValue }, async () => {
  const address = email();
  const first = await makeCustomer({ email: address });
  const duplicate = await db.customer.create({ data: { id: `otp-test-${randomUUID()}`, name: "Other identity", email: address, passwordHash: "fixture" } }).then(value => value, error => error);
  assert.equal(duplicate.code, "P2002");
  assert.equal(await db.customer.count({ where: { email: address } }), 1);
  assert.equal(first.normalizedPhone, null);
});

test("replay token insert is unique under concurrency and rolls back atomically with a customer transaction", { skip: !urlValue }, async () => {
  const tokenHash = randomUUID().replaceAll("-", "").padEnd(64, "a").slice(0, 64);
  const expiresAt = new Date(Date.now() + 60_000);
  const results = await Promise.allSettled([0, 1].map(() => db.$transaction(tx => tx.customerOtpAccessToken.create({ data: { id: `otp-test-${randomUUID()}`, tokenHash, expiresAt } }))));
  assert.equal(results.filter(result => result.status === "fulfilled").length, 1);
  assert.equal(results.filter(result => result.status === "rejected").length, 1);

  const rollbackHash = randomUUID().replaceAll("-", "").padEnd(64, "b").slice(0, 64);
  const existing = await makeCustomer();
  await assert.rejects(db.$transaction(async tx => {
    await tx.customerOtpAccessToken.create({ data: { id: `otp-test-${randomUUID()}`, tokenHash: rollbackHash, expiresAt } });
    await tx.customer.create({ data: { id: `otp-test-${randomUUID()}`, name: "Rollback", email: existing.email, passwordHash: "fixture" } });
  }));
  assert.equal(await db.customerOtpAccessToken.count({ where: { tokenHash: rollbackHash } }), 0);
});

test("OTP session version rotation invalidates the prior version and OTP settings toggle dynamically", { skip: !urlValue }, async () => {
  const customer = await makeCustomer({ normalizedPhone: `91${Math.floor(6000000000 + Math.random() * 3999999999)}` });
  const oldVersion = customer.sessionVersion;
  const rotated = await db.customer.update({ where: { id: customer.id }, data: { sessionVersion: { increment: 1 }, lastLoginAt: new Date(), lastLoginMethod: "mobile_otp" } });
  assert.equal(rotated.sessionVersion, oldVersion + 1);
  assert.equal(rotated.lastLoginMethod, "mobile_otp");
  const settings = await db.storeSettings.upsert({ where: { id: "primary" }, create: { id: "primary", customerOtpEnabled: false }, update: { customerOtpEnabled: false } });
  assert.equal(settings.customerOtpEnabled, false);
  await db.storeSettings.update({ where: { id: "primary" }, data: { customerOtpEnabled: true } });
  assert.equal((await db.storeSettings.findUnique({ where: { id: "primary" }, select: { customerOtpEnabled: true } }))?.customerOtpEnabled, true);
  const oldEnv = { master: process.env.CUSTOMER_OTP_ENABLED, auth: process.env.MSG91_AUTH_KEY, widget: process.env.MSG91_WIDGET_ID };
  process.env.CUSTOMER_OTP_ENABLED = "true";
  process.env.MSG91_AUTH_KEY = "mock-server-key";
  process.env.MSG91_WIDGET_ID = "mock-widget-id";
  const { customerOtpEnabled } = await import("../src/lib/customer-otp");
  appPrisma = (await import("../src/lib/prisma")).prisma;
  assert.equal(await customerOtpEnabled(), true);
  process.env.CUSTOMER_OTP_ENABLED = "false";
  assert.equal(await customerOtpEnabled(), false);
  if (oldEnv.master === undefined) delete process.env.CUSTOMER_OTP_ENABLED; else process.env.CUSTOMER_OTP_ENABLED = oldEnv.master;
  if (oldEnv.auth === undefined) delete process.env.MSG91_AUTH_KEY; else process.env.MSG91_AUTH_KEY = oldEnv.auth;
  if (oldEnv.widget === undefined) delete process.env.MSG91_WIDGET_ID; else process.env.MSG91_WIDGET_ID = oldEnv.widget;
});

test("activity records are masked and retention can remove expired activity", { skip: !urlValue }, async () => {
  const recent = await db.customerOtpActivity.create({ data: { id: `otp-test-${randomUUID()}`, maskedPhone: "+91 ••••••3210", outcome: "success", category: "otp-test-retention" } });
  await db.customerOtpActivity.create({ data: { id: `otp-test-${randomUUID()}`, maskedPhone: "+91 ••••••3210", outcome: "failure", category: "otp-test-retention", createdAt: new Date(Date.now() - 31 * 86400_000) } });
  await db.customerOtpActivity.deleteMany({ where: { createdAt: { lt: new Date(Date.now() - 30 * 86400_000) }, category: { startsWith: "otp-test-" } } });
  const records = await db.customerOtpActivity.findMany({ where: { category: "otp-test-retention" } });
  assert.equal(records.length, 1);
  assert.equal(records[0].id, recent.id);
  assert.match(records[0].maskedPhone ?? "", /••••••/);
});

test("real OTP request and verification routes create a mobile-only account and reject invalid or replayed codes", { skip: !urlValue }, async () => {
  await db.storeSettings.update({ where: { id: "primary" }, data: { customerOtpEnabled: true, customerEmailLoginEnabled: true } });
  const requestRoute = (await import("../src/app/api/customer/otp/request/route")).POST;
  const verifyRoute = (await import("../src/app/api/customer/otp/verify/route")).POST;
  const phone = `9${Math.floor(100000000 + Math.random() * 899999999)}`;
  const sent = await invoke(requestRoute, "/api/customer/otp/request", { body: { phone: `91${phone}`, action: "send" } });
  assert.equal(sent.status, 200);
  const sendBody = await sent.json() as { sent: boolean; requestId: string };
  otpTokenHashes.push(msg91PendingRequestHash(`91${phone}`, sendBody.requestId));
  assert.equal(sendBody.sent, true);
  assert.ok(sendBody.requestId.startsWith("mock-request-"));
  const retried = await invoke(requestRoute, "/api/customer/otp/request", { body: { phone, action: "resend", requestId: sendBody.requestId } });
  assert.equal(retried.status, 200);
  const phoneRateKey = `customer:otp-send-phone:${createHash("sha256").update(`91${phone}`).digest("hex")}`;
  const dailyRateKey = `customer:otp-global-daily:${createHash("sha256").update(new Date().toISOString().slice(0, 10)).digest("hex")}`;
  const dailyBeforeRejectedRequest = await db.paymentRateLimit.findUnique({ where: { key: dailyRateKey }, select: { count: true } });
  const now = new Date();
  await db.paymentRateLimit.upsert({ where: { key: phoneRateKey }, create: { key: phoneRateKey, count: 3, windowStart: now, expiresAt: new Date(now.getTime() + 15 * 60_000) }, update: { count: 3, windowStart: now, expiresAt: new Date(now.getTime() + 15 * 60_000) } });
  const rateRejected = await invoke(requestRoute, "/api/customer/otp/request", { body: { phone: `91${phone}`, action: "send" } });
  assert.equal(rateRejected.status, 429);
  assert.equal((await db.paymentRateLimit.findUnique({ where: { key: dailyRateKey }, select: { count: true } }))?.count ?? null, dailyBeforeRejectedRequest?.count ?? null);
  await db.paymentRateLimit.deleteMany({ where: { key: phoneRateKey } });
  const invalid = await invoke(verifyRoute, "/api/customer/otp/verify", { body: { phone, requestId: sendBody.requestId, otp: "000000", termsAccepted: true } });
  assert.equal(invalid.status, 401);
  mockProviderMobile = "919999999999";
  const mismatched = await invoke(verifyRoute, "/api/customer/otp/verify", { body: { phone, requestId: sendBody.requestId, otp: "123456", termsAccepted: true } });
  assert.equal(mismatched.status, 401);
  const secondSend = await invoke(requestRoute, "/api/customer/otp/request", { body: { phone: `91${phone}`, action: "send" } });
  const secondSendBody = await secondSend.json() as { requestId: string };
  mockProviderAccessToken = `mock-provider-access-token-${randomUUID()}`;
  otpTokenHashes.push(msg91PendingRequestHash(`91${phone}`, secondSendBody.requestId), msg91ConsumedTokenHash(mockProviderAccessToken));
  mockProviderMobile = `91${phone}`;
  const body = { phone, requestId: secondSendBody.requestId, otp: "123456", termsAccepted: true };
  const verified = await invoke(verifyRoute, "/api/customer/otp/verify", { body });
  assert.equal(verified.status, 200);
  const response = await verified.json() as { emailVerificationRequired: boolean; returnTo: string };
  assert.equal(response.emailVerificationRequired, false);
  assert.equal(response.returnTo, "/account");
  const cookie = verified.headers.get("set-cookie") ?? "";
  assert.match(cookie, /HttpOnly/);
  const customer = await db.customer.findUnique({ where: { normalizedPhone: `91${phone}` } });
  assert.ok(customer);
  ids.push(customer!.id);
  assert.equal(customer!.email, null);
  assert.equal(customer!.name, "Mobile customer");
  assert.equal(customer!.emailVerifiedAt, null);
  assert.ok(customer!.mobileVerifiedAt);
  const replay = await invoke(verifyRoute, "/api/customer/otp/verify", { body });
  assert.equal(replay.status, 401);
});

test("OTP login prioritizes verified owners over legacy collisions and covers signup, recovery, concurrency, OTP rejection, and 24-hour sessions", { skip: !urlValue }, async () => {
  await db.storeSettings.update({ where: { id: "primary" }, data: { customerOtpEnabled: true, customerEmailLoginEnabled: true } });
  const requestRoute = (await import("../src/app/api/customer/otp/request/route")).POST;
  const verifyRoute = (await import("../src/app/api/customer/otp/verify/route")).POST;
  const currentRoute = (await import("../src/app/api/customer/me/route")).GET;
  const mobileAccountRoute = (await import("../src/app/api/customer/account/route")).GET;
  const logoutRoute = (await import("../src/app/api/customer/logout/route")).POST;
  const { CUSTOMER_COOKIE } = await import("../src/lib/customer-auth-core");
  const registration = async (phone: string) => {
    const sent = await invoke(requestRoute, "/api/customer/otp/request", { body: { phone, action: "send" } });
    assert.equal(sent.status, 200);
    const { requestId } = await sent.json() as { requestId: string };
    otpTokenHashes.push(msg91PendingRequestHash(phone, requestId));
    return requestId;
  };
  const newPhone = `91${Math.floor(6000000000 + Math.random() * 3999999999)}`;
  const newRequest = await registration(newPhone);
  mockProviderMobile = newPhone;
  mockProviderAccessToken = `mock-provider-access-token-${randomUUID()}`;
  otpTokenHashes.push(msg91ConsumedTokenHash(mockProviderAccessToken));
  const created = await invoke(verifyRoute, "/api/customer/otp/verify", { body: { phone: newPhone, requestId: newRequest, otp: "123456", termsAccepted: true } });
  assert.equal(created.status, 200);
  const createdCookieHeader = created.headers.get("set-cookie") ?? "";
  assert.match(createdCookieHeader, /HttpOnly/i);
  assert.match(createdCookieHeader, /SameSite=Lax/i);
  assert.match(createdCookieHeader, /Max-Age=86400/i);
  const createdCookie = createdCookieHeader.split(";")[0];
  const newCustomer = await db.customer.findUnique({ where: { normalizedPhone: newPhone } });
  assert.ok(newCustomer);
  ids.push(newCustomer!.id);
  assert.equal(newCustomer!.email, null);
  assert.equal(newCustomer!.name, "Mobile customer");
  assert.equal(newCustomer!.mobileVerifiedAt instanceof Date, true);
  const mobileProfile = await invoke(currentRoute, "/api/customer/me", { cookie: createdCookie });
  assert.equal(mobileProfile.status, 200);
  assert.equal(((await mobileProfile.json()) as { customer: { name: string } }).customer.name, "");
  const mobileAccount = await invoke(mobileAccountRoute, "/api/customer/account", { cookie: createdCookie });
  assert.equal(mobileAccount.status, 200);
  assert.equal(((await mobileAccount.json()) as { profile: { email: string | null; emailVerifiedAt: Date | null; mobileVerifiedAt: Date | null } }).profile.email, null);

  const { saveCheckoutCustomerDetails } = await import("../src/lib/checkout/save-customer-details");
  const checkoutDetails = { name: "Checkout Test Name", phone: "9876543210", address: "14 Checkout Road, Test Area", landmark: "Near Test Hall", city: "Chennai", state: "Tamil Nadu", pincode: "600001" };
  const { checkoutRequestSchema } = await import("../src/lib/checkout/order-validation");
  assert.equal(checkoutRequestSchema.safeParse({ customer: { ...checkoutDetails, email: "" }, items: [{ productId: "test-product", quantity: 1 }], couponCode: null }).success, true);
  assert.equal(checkoutRequestSchema.safeParse({ customer: { ...checkoutDetails, email: "delivery@example.invalid" }, items: [{ productId: "test-product", quantity: 1 }], couponCode: null }).success, true);
  assert.equal(checkoutRequestSchema.safeParse({ customer: { ...checkoutDetails, email: "not-an-email" }, items: [{ productId: "test-product", quantity: 1 }], couponCode: null }).success, false);
  await db.$transaction(tx => saveCheckoutCustomerDetails(tx, newCustomer!.id, checkoutDetails));
  const updatedMobile = await db.customer.findUnique({ where: { id: newCustomer!.id } });
  assert.equal(updatedMobile?.name, checkoutDetails.name);
  assert.equal(updatedMobile?.phone, `+${newPhone}`);
  assert.equal(updatedMobile?.normalizedPhone, newPhone);
  const savedAddress = await db.customerAddress.findFirst({ where: { customerId: newCustomer!.id, address: checkoutDetails.address } });
  assert.equal(savedAddress?.name, checkoutDetails.name);
  assert.equal(savedAddress?.phone, checkoutDetails.phone);
  await db.$transaction(tx => saveCheckoutCustomerDetails(tx, newCustomer!.id, { ...checkoutDetails, name: "Changed Shipping Name", address: "15 Other Checkout Road, Test Area" }));
  assert.equal((await db.customer.findUnique({ where: { id: newCustomer!.id } }))?.name, checkoutDetails.name);

  const existingProfile = await makeCustomer({ normalizedPhone: `91${Math.floor(6000000000 + Math.random() * 3999999999)}` });
  await db.$transaction(tx => saveCheckoutCustomerDetails(tx, existingProfile.id, { ...checkoutDetails, address: "16 Existing Profile Road, Test Area" }));
  assert.equal((await db.customer.findUnique({ where: { id: existingProfile.id } }))?.name, existingProfile.name);
  assert.equal((await db.customer.findUnique({ where: { id: existingProfile.id } }))?.normalizedPhone, existingProfile.normalizedPhone);

  env("EMAIL_PROVIDER", "resend");
  env("RESEND_API_KEY", "mock-resend-key-not-a-real-secret");
  env("PASSWORD_RESET_EMAIL_FROM", "Srikalahasti Test <accounts@example.invalid>");
  env("NODE_ENV", "development");
  env("APP_BASE_URL", "http://localhost:3000");
  const credentialsRoute = (await import("../src/app/api/customer/account/credentials/route")).POST;
  const verificationRoute = (await import("../src/app/api/customer/verify/route")).POST;
  const linkedEmail = email();
  const linkedPassword = "mobile-customer-email-password";
  const linked = await invoke(credentialsRoute, "/api/customer/account/credentials", { cookie: createdCookie, body: { email: linkedEmail, password: linkedPassword, confirmPassword: linkedPassword } });
  assert.equal(linked.status, 200);
  assert.equal(mockEmailDeliveries.length, 1);
  const verifyText = String(mockEmailDeliveries[0].text);
  const verifyUrlMatch = verifyText.match(/http:\/\/localhost:3000\/verify-email\?token=[^\s]+/);
  assert.ok(verifyUrlMatch);
  const verificationToken = new URL(verifyUrlMatch![0]).searchParams.get("token");
  assert.ok(verificationToken);
  assert.equal((await db.customer.findUnique({ where: { id: newCustomer!.id } }))?.emailVerifiedAt, null);
  const accountWithUnverifiedEmail = await invoke(mobileAccountRoute, "/api/customer/account", { cookie: createdCookie });
  assert.equal(accountWithUnverifiedEmail.status, 200);
  const linkedAccount = await accountWithUnverifiedEmail.json() as { profile: { email: string | null; emailVerifiedAt: Date | null; mobileVerifiedAt: Date | null } };
  assert.equal(linkedAccount.profile.email, linkedEmail);
  assert.equal(linkedAccount.profile.emailVerifiedAt, null);
  assert.ok(linkedAccount.profile.mobileVerifiedAt);
  const verifiedEmail = await invoke(verificationRoute, "/api/customer/verify", { body: { token: verificationToken } });
  assert.equal(verifiedEmail.status, 200);
  assert.ok((await db.customer.findUnique({ where: { id: newCustomer!.id } }))?.emailVerifiedAt);
  const emailLogin = await invoke((await import("../src/app/api/customer/login/route")).POST, "/api/customer/login", { body: { email: linkedEmail, password: linkedPassword } });
  assert.equal(emailLogin.status, 200);

  const registerRoute = (await import("../src/app/api/customer/register/route")).POST;
  const resendVerificationRoute = (await import("../src/app/api/customer/resend-verification/route")).POST;
  const forgotPasswordRoute = (await import("../src/app/api/customer/forgot-password/route")).POST;
  const emailOnly = email();
  const emailOnlyPassword = "EmailOnlyTest123!";
  const emailRegistration = await invoke(registerRoute, "/api/customer/register", { body: { name: "Email Test Customer", email: emailOnly, password: emailOnlyPassword, confirmPassword: emailOnlyPassword, termsAccepted: true } });
  assert.equal(emailRegistration.status, 200);
  const emailOnlyCustomer = await db.customer.findUnique({ where: { email: emailOnly } });
  assert.ok(emailOnlyCustomer);
  ids.push(emailOnlyCustomer!.id);
  assert.equal(emailOnlyCustomer!.emailVerifiedAt, null);
  const emailBeforeResend = mockEmailDeliveries.length;
  const resentVerification = await invoke(resendVerificationRoute, "/api/customer/resend-verification", { body: { email: emailOnly } });
  assert.equal(resentVerification.status, 200);
  assert.equal(mockEmailDeliveries.length, emailBeforeResend + 1);
  const resentText = String(mockEmailDeliveries.at(-1)?.text);
  const resentUrl = resentText.match(/http:\/\/localhost:3000\/verify-email\?token=[^\s]+/)?.[0];
  assert.ok(resentUrl);
  const resentToken = new URL(resentUrl!).searchParams.get("token");
  assert.ok(resentToken);
  const resentVerificationResult = await invoke(verificationRoute, "/api/customer/verify", { body: { token: resentToken } });
  assert.equal(resentVerificationResult.status, 200);
  assert.ok((await db.customer.findUnique({ where: { id: emailOnlyCustomer!.id } }))?.emailVerifiedAt);

  const emailBeforeReset = mockEmailDeliveries.length;
  const forgotPassword = await invoke(forgotPasswordRoute, "/api/customer/forgot-password", { body: { email: emailOnly } });
  assert.equal(forgotPassword.status, 200);
  assert.equal(mockEmailDeliveries.length, emailBeforeReset + 1);
  const resetText = String(mockEmailDeliveries.at(-1)?.text);
  const resetUrl = resetText.match(/http:\/\/localhost:3000\/reset-password#[^\s]+/)?.[0];
  assert.ok(resetUrl);
  const resetToken = new URL(resetUrl!).hash.slice(1).split("=").at(-1);
  assert.ok(resetToken);
  const resetPasswordRoute = (await import("../src/app/api/customer/reset-password/route")).POST;
  const resetPassword = "EmailResetTest456!";
  const resetResult = await invoke(resetPasswordRoute, "/api/customer/reset-password", { body: { token: resetToken, password: resetPassword } });
  assert.equal(resetResult.status, 200);
  const emailLoginAfterReset = await invoke((await import("../src/app/api/customer/login/route")).POST, "/api/customer/login", { body: { email: emailOnly, password: resetPassword } });
  assert.equal(emailLoginAfterReset.status, 200);

  const existingPhone = `91${Math.floor(6000000000 + Math.random() * 3999999999)}`;
  const existing = await makeCustomer({ normalizedPhone: existingPhone });
  const existingRequest = await registration(existingPhone);
  mockProviderMobile = existingPhone;
  mockProviderAccessToken = `mock-provider-access-token-${randomUUID()}`;
  otpTokenHashes.push(msg91ConsumedTokenHash(mockProviderAccessToken));
  const providerCallsBeforeSessionRead = mockProviderVerifyCalls;
  const existingLogin = await invoke(verifyRoute, "/api/customer/otp/verify", { body: { phone: existingPhone, requestId: existingRequest, otp: "123456" } });
  assert.equal(existingLogin.status, 200);
  const existingCookie = (existingLogin.headers.get("set-cookie") ?? "").split(";")[0];
  const payload = decodeJwt(existingCookie.slice(CUSTOMER_COOKIE.length + 1));
  assert.equal((payload.exp ?? 0) - (payload.iat ?? 0), CUSTOMER_SESSION_TTL_SECONDS);
  assert.equal((await invoke(currentRoute, "/api/customer/me", { cookie: existingCookie })).status, 200);
  assert.equal((await invoke(currentRoute, "/api/customer/me", { cookie: existingCookie })).status, 200);
  assert.equal(mockProviderVerifyCalls, providerCallsBeforeSessionRead + 1);

  const collisionPhone = `91${Math.floor(6000000000 + Math.random() * 3999999999)}`;
  const verifiedOwner = await makeCustomer({ normalizedPhone: collisionPhone });
  const legacyOwners = await Promise.all([0, 1].map(index => db.customer.create({ data: {
    id: `otp-test-${randomUUID()}`,
    name: `Legacy Collision ${index}`,
    email: email(),
    phone: `+91 ${collisionPhone.slice(2, 7)}-${collisionPhone.slice(7)}`,
    normalizedPhone: null,
    mobileVerifiedAt: null,
    passwordHash: "fixture",
  } })));
  ids.push(...legacyOwners.map(owner => owner.id));
  const verifiedAddress = await db.customerAddress.create({ data: { customerId: verifiedOwner.id, name: verifiedOwner.name, phone: `+${collisionPhone}`, address: "21 Verified Owner Street", city: "Chennai", state: "Tamil Nadu", pincode: "600001" } });
  const legacyAddresses = await Promise.all(legacyOwners.map((owner, index) => db.customerAddress.create({ data: { customerId: owner.id, name: owner.name, phone: `+${collisionPhone}`, address: `${31 + index} Legacy Private Street`, city: "Chennai", state: "Tamil Nadu", pincode: "600001" } })));
  const verifiedOrder = await db.order.create({ data: { id: `otp-test-order-${randomUUID()}`, orderNumber: `OTPTEST-${randomUUID()}`, customerName: verifiedOwner.name, customerEmail: verifiedOwner.email!, customerId: verifiedOwner.id, customerPhone: `+${collisionPhone}`, address: "21 Verified Owner Street", city: "Chennai", state: "Tamil Nadu", pincode: "600001", subtotal: "100.00", totalAmount: "100.00" } });
  const legacyOrders = await Promise.all(legacyOwners.map((owner, index) => db.order.create({ data: { id: `otp-test-order-${randomUUID()}`, orderNumber: `OTPTEST-${randomUUID()}`, customerName: owner.name, customerEmail: owner.email!, customerId: owner.id, customerPhone: `+${collisionPhone}`, address: `${31 + index} Legacy Private Street`, city: "Chennai", state: "Tamil Nadu", pincode: "600001", subtotal: "200.00", totalAmount: "200.00" } })));
  const collisionRequest = await registration(collisionPhone);
  mockProviderMobile = collisionPhone;
  mockProviderAccessToken = `mock-provider-access-token-${randomUUID()}`;
  otpTokenHashes.push(msg91ConsumedTokenHash(mockProviderAccessToken));
  const collisionLogin = await invoke(verifyRoute, "/api/customer/otp/verify", { body: { phone: collisionPhone, requestId: collisionRequest, otp: "123456", termsAccepted: true } });
  assert.equal(collisionLogin.status, 200);
  const collisionCookie = (collisionLogin.headers.get("set-cookie") ?? "").split(";")[0];
  assert.equal(decodeJwt(collisionCookie.slice(CUSTOMER_COOKIE.length + 1)).sub, verifiedOwner.id);
  const collisionProfileResponse = await invoke(currentRoute, "/api/customer/me", { cookie: collisionCookie });
  assert.equal(((await collisionProfileResponse.json()) as { customer: { id: string } }).customer.id, verifiedOwner.id);
  const accountRoute = (await import("../src/app/api/customer/account/route")).GET;
  const accountResponse = await invoke(accountRoute, "/api/customer/account", { cookie: collisionCookie });
  assert.equal(accountResponse.status, 200);
  const visibleAccount = await accountResponse.json() as { addresses: { id: string }[]; orders: { id: string }[] };
  assert.deepEqual(visibleAccount.addresses.map(address => address.id), [verifiedAddress.id]);
  assert.deepEqual(visibleAccount.orders.map(order => order.id), [verifiedOrder.id]);
  const preservedLegacyOwners = await db.customer.findMany({ where: { id: { in: legacyOwners.map(owner => owner.id) } }, select: { id: true, phone: true, normalizedPhone: true, mobileVerifiedAt: true } });
  assert.equal(preservedLegacyOwners.length, 2);
  assert.ok(preservedLegacyOwners.every(owner => owner.normalizedPhone === null && owner.mobileVerifiedAt === null && owner.phone === `+91 ${collisionPhone.slice(2, 7)}-${collisionPhone.slice(7)}`));
  assert.equal(await db.customerAddress.count({ where: { id: { in: legacyAddresses.map(address => address.id) } } }), 2);
  assert.equal(await db.order.count({ where: { id: { in: legacyOrders.map(order => order.id) } } }), 2);

  const expiredToken = await new SignJWT({ role: "customer", sv: existing.sessionVersion }).setProtectedHeader({ alg: "HS256" }).setSubject(existing.id).setIssuedAt(Math.floor(Date.now() / 1000) - CUSTOMER_SESSION_TTL_SECONDS - 1).setExpirationTime(Math.floor(Date.now() / 1000) - 1).sign(new TextEncoder().encode(process.env.CUSTOMER_SESSION_SECRET));
  assert.equal((await invoke(currentRoute, "/api/customer/me", { cookie: `${CUSTOMER_COOKIE}=${expiredToken}` })).status, 401);
  const logout = await invoke(logoutRoute, "/api/customer/logout", { method: "POST", cookie: existingCookie });
  assert.match(logout.headers.get("set-cookie") ?? "", /Max-Age=0/i);
  assert.equal((await invoke(currentRoute, "/api/customer/me", { cookie: existingCookie })).status, 401);
  assert.equal((await invoke(currentRoute, "/api/customer/me")).status, 401);

  const concurrentPhone = `91${Math.floor(6000000000 + Math.random() * 3999999999)}`;
  const concurrentRequest = await registration(concurrentPhone);
  const secondConcurrentRequest = await registration(concurrentPhone);
  mockProviderMobile = concurrentPhone;
  mockProviderTokenByRequest = true;
  const concurrentBodies = [concurrentRequest, secondConcurrentRequest].map(requestId => ({ phone: concurrentPhone, requestId, otp: "123456", termsAccepted: true }));
  const concurrentResults = await Promise.all(concurrentBodies.map(body => invoke(verifyRoute, "/api/customer/otp/verify", { body })));
  mockProviderTokenByRequest = false;
  otpTokenHashes.push(...[concurrentRequest, secondConcurrentRequest].map(requestId => msg91ConsumedTokenHash(`mock-provider-access-token-${requestId}`)));
  assert.ok(concurrentResults.some(result => result.status === 200));
  assert.ok(concurrentResults.every(result => result.status === 200 || result.status === 401));
  assert.equal(await db.customer.count({ where: { normalizedPhone: concurrentPhone } }), 1);
  const concurrentCustomer = await db.customer.findUnique({ where: { normalizedPhone: concurrentPhone }, select: { id: true } });
  if (concurrentCustomer) ids.push(concurrentCustomer.id);

  const expiredPhone = `91${Math.floor(6000000000 + Math.random() * 3999999999)}`;
  const expiredRequestId = `expired-${randomUUID()}`;
  const expiredHash = msg91PendingRequestHash(expiredPhone, expiredRequestId);
  otpTokenHashes.push(expiredHash);
  await db.customerOtpAccessToken.create({ data: { id: randomUUID(), tokenHash: expiredHash, expiresAt: new Date(Date.now() - 1000) } });
  assert.equal((await invoke(verifyRoute, "/api/customer/otp/verify", { body: { phone: expiredPhone, requestId: expiredRequestId, otp: "123456" } })).status, 401);

  const unverifiedPhone = `91${Math.floor(6000000000 + Math.random() * 3999999999)}`;
  const unverified = await db.customer.create({ data: { id: `otp-test-${randomUUID()}`, name: "Unverified Legacy", email: email(), phone: `+${unverifiedPhone}`, normalizedPhone: unverifiedPhone, passwordHash: "fixture", mobileVerifiedAt: null } });
  ids.push(unverified.id);
  const unverifiedRequest = await registration(unverifiedPhone);
  mockProviderMobile = unverifiedPhone;
  mockProviderAccessToken = `mock-provider-access-token-${randomUUID()}`;
  otpTokenHashes.push(msg91ConsumedTokenHash(mockProviderAccessToken));
  const unverifiedAttempt = await invoke(verifyRoute, "/api/customer/otp/verify", { body: { phone: unverifiedPhone, requestId: unverifiedRequest, otp: "123456" } });
  assert.equal(unverifiedAttempt.status, 403);
  assert.equal(await db.customer.count({ where: { normalizedPhone: unverifiedPhone } }), 1);
  assert.equal(unverifiedAttempt.headers.get("set-cookie"), null);

  const legacyPhone = "+91 98765-43210";
  const legacyOwner = await db.customer.create({ data: { id: `otp-test-${randomUUID()}`, name: "Legacy Formatted Phone", email: email(), phone: legacyPhone, passwordHash: "fixture" } });
  ids.push(legacyOwner.id);
  const legacyDigits = `91${Math.floor(6000000000 + Math.random() * 3999999999)}`;
  const legacyLocalPhone = `+91 ${legacyDigits.slice(2, 7)}-${legacyDigits.slice(7)}`;
  const legacyOtpOwner = await db.customer.create({ data: { id: `otp-test-${randomUUID()}`, name: "Legacy OTP Phone", email: email(), phone: legacyLocalPhone, passwordHash: "fixture" } });
  ids.push(legacyOtpOwner.id);
  const legacyOtpRequest = await registration(legacyDigits);
  mockProviderMobile = legacyDigits;
  mockProviderAccessToken = `mock-provider-access-token-${randomUUID()}`;
  otpTokenHashes.push(msg91ConsumedTokenHash(mockProviderAccessToken));
  const legacyOtpAttempt = await invoke(verifyRoute, "/api/customer/otp/verify", { body: { phone: legacyDigits, requestId: legacyOtpRequest, otp: "123456" } });
  assert.equal(legacyOtpAttempt.status, 403);
  assert.equal(await db.customer.count({ where: { normalizedPhone: legacyDigits } }), 0);
  assert.equal((await db.customer.findUnique({ where: { id: legacyOtpOwner.id } }))?.phone, legacyLocalPhone);
  const registerRouteForDuplicate = (await import("../src/app/api/customer/register/route")).POST;
  const duplicateRegistration = await invoke(registerRouteForDuplicate, "/api/customer/register", { body: { name: "Duplicate Phone", email: email(), phone: "919876543210", password: "local-test-password", confirmPassword: "local-test-password", termsAccepted: true } });
  assert.equal(duplicateRegistration.status, 409);
  const duplicateBody = await duplicateRegistration.json() as { code: string; mobileOtpAvailable: boolean };
  assert.equal(duplicateBody.code, "MOBILE_ALREADY_REGISTERED");
  assert.equal(duplicateBody.mobileOtpAvailable, true);

  const providerFailurePhone = `91${Math.floor(6000000000 + Math.random() * 3999999999)}`;
  const providerFailureRequest = await registration(providerFailurePhone);
  mockProviderMobile = providerFailurePhone;
  mockProviderFailure = true;
  const providerFailure = await invoke(verifyRoute, "/api/customer/otp/verify", { body: { phone: providerFailurePhone, requestId: providerFailureRequest, otp: "123456" } });
  mockProviderFailure = false;
  assert.equal(providerFailure.status, 401);
  assert.equal(await db.customer.count({ where: { normalizedPhone: providerFailurePhone } }), 0);

  env("TRUSTED_PROXY_IP_HEADER", "");
  const aggregatePhone = `91${Math.floor(6000000000 + Math.random() * 3999999999)}`;
  const aggregateRequest = await registration(aggregatePhone);
  const aggregateKey = `customer:otp-verify-aggregate:${createHash("sha256").update("all").digest("hex")}`;
  const now = new Date();
  const expiresAt = new Date(now.getTime() + 15 * 60_000);
  await db.paymentRateLimit.upsert({ where: { key: aggregateKey }, create: { key: aggregateKey, count: 500, windowStart: now, expiresAt }, update: { count: 500, windowStart: now, expiresAt } });
  mockProviderMobile = aggregatePhone;
  mockProviderAccessToken = `mock-provider-access-token-${randomUUID()}`;
  const providerCallsBeforeLimit = mockProviderVerifyCalls;
  const aggregateLimited = await invoke(verifyRoute, "/api/customer/otp/verify", { body: { phone: aggregatePhone, requestId: aggregateRequest, otp: "123456" } });
  assert.equal(aggregateLimited.status, 429);
  assert.equal(mockProviderVerifyCalls, providerCallsBeforeLimit);
  await db.paymentRateLimit.deleteMany({ where: { key: aggregateKey } });
});

test("real admin controls support both, OTP-only and email-only modes, reject both-off, and preserve sessions", { skip: !urlValue }, async () => {
  const adminRoute = await import("../src/app/api/admin/customer-otp/route");
  const id = `otp-test-admin-${randomUUID()}`;
  adminIds.push(id);
  await db.adminUser.create({ data: { id, name: "OTP Admin Fixture", email: email(), passwordHash: "test-only" } });
  const { createAdminSession, ADMIN_COOKIE } = await import("../src/lib/admin-auth");
  const adminCookie = `${ADMIN_COOKIE}=${await createAdminSession(id)}`;
  await db.storeSettings.upsert({ where: { id: "primary" }, create: { id: "primary", customerOtpEnabled: true, customerEmailLoginEnabled: true }, update: { customerOtpEnabled: true, customerEmailLoginEnabled: true } });
  const report = await invoke(adminRoute.GET, "/api/admin/customer-otp", { cookie: adminCookie });
  assert.equal(report.status, 200);
  const reportData = await report.json() as { enabled: boolean; emailEnabled: boolean; providerUsage: { walletBalance: unknown; today: { sent: number | null; charges: number | null } | null } };
  assert.equal(reportData.enabled, true);
  assert.equal(reportData.emailEnabled, true);
  assert.equal(reportData.providerUsage.walletBalance, null);
  assert.equal(reportData.providerUsage.today?.sent, 0);
  assert.equal(reportData.providerUsage.today?.charges, null);

  const { createCustomerSession, CUSTOMER_COOKIE } = await import("../src/lib/customer-auth").then(async module => ({ ...module, ...(await import("../src/lib/customer-auth-core")) }));
  const customer = await makeCustomer({ normalizedPhone: `91${Math.floor(6000000000 + Math.random() * 3999999999)}` });
  const session = await createCustomerSession(customer.id, customer.sessionVersion);
  const cookie = `${CUSTOMER_COOKIE}=${session}`;
  const otpOnly = await invoke(adminRoute.PUT, "/api/admin/customer-otp", { method: "PUT", body: { emailEnabled: false }, cookie: adminCookie });
  assert.equal(otpOnly.status, 200);
  const loginRoute = (await import("../src/app/api/customer/login/route")).POST;
  assert.equal((await invoke(loginRoute, "/api/customer/login", { body: { email: customer.email, password: "wrong-password" }, cookie })).status, 503);
  const current = (await import("../src/app/api/customer/me/route")).GET;
  assert.equal((await invoke(current, "/api/customer/me", { cookie })).status, 200);

  const emailOnly = await invoke(adminRoute.PUT, "/api/admin/customer-otp", { method: "PUT", body: { enabled: false, emailEnabled: true }, cookie: adminCookie });
  assert.equal(emailOnly.status, 200);
  assert.equal((await invoke(loginRoute, "/api/customer/login", { body: { email: customer.email, password: "wrong-password" } })).status, 401);
  const requestRoute = (await import("../src/app/api/customer/otp/request/route")).POST;
  assert.equal((await invoke(requestRoute, "/api/customer/otp/request", { body: { phone: "9876543210", action: "send" } })).status, 503);
  const bothOff = await invoke(adminRoute.PUT, "/api/admin/customer-otp", { method: "PUT", body: { enabled: false, emailEnabled: false }, cookie: adminCookie });
  assert.equal(bothOff.status, 400);
  await db.storeSettings.update({ where: { id: "primary" }, data: { customerOtpEnabled: true, customerEmailLoginEnabled: true } });
});

test("real email/password login retains verified-email gate and Buy Now return path; guest payment creation rejects", { skip: !urlValue }, async () => {
  await db.storeSettings.update({ where: { id: "primary" }, data: { customerOtpEnabled: true, customerEmailLoginEnabled: true } });
  const loginRoute = (await import("../src/app/api/customer/login/route")).POST;
  const customer = await makeCustomer();
  const password = "otp-email-login-test";
  await db.customer.update({ where: { id: customer.id }, data: { passwordHash: await hash(password, 10) } });
  const rejected = await invoke(loginRoute, "/api/customer/login", { body: { email: customer.email, password, returnTo: "/checkout?buyNow=1" } });
  assert.equal(rejected.status, 403);
  await db.customer.update({ where: { id: customer.id }, data: { emailVerifiedAt: new Date() } });
  const accepted = await invoke(loginRoute, "/api/customer/login", { body: { email: customer.email, password, returnTo: "/checkout?buyNow=1" } });
  assert.equal(accepted.status, 200);
  assert.equal((await accepted.json() as { returnTo: string }).returnTo, "/checkout?buyNow=1");
  const paymentCreate = (await import("../src/app/api/payments/create-order/route")).POST;
  const guest = await invoke(paymentCreate, "/api/payments/create-order", { body: { checkoutKey: `otp-test-${randomUUID()}` } });
  assert.equal(guest.status, 401);
});
