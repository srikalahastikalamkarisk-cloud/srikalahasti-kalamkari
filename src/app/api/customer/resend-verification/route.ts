import { NextRequest, NextResponse } from "next/server";
import { isValidRequestOrigin } from "@/lib/request-origin";
import { randomUUID } from "node:crypto";
import { prisma } from "@/lib/prisma";
import { createCustomerToken, CUSTOMER_VERIFICATION_TTL_MS } from "@/lib/customer-auth-core";
import { sendVerificationEmail } from "@/lib/customer-email";
import { checkCustomerRateLimit } from "@/lib/customer-rate-limit";
import { trustedClientIp } from "@/lib/customer-otp";
export const runtime = "nodejs";
const generic = (requestId: string) => NextResponse.json({ success: true, message: "If this account needs verification, a new link will be sent." }, { headers: { "Cache-Control": "no-store", "X-Request-Id": requestId } });
export async function POST(request: NextRequest) {
  const requestId = randomUUID();
  try {
    if (!isValidRequestOrigin(request)) return NextResponse.json({ error: "Invalid request.", requestId }, { status: 400, headers: { "X-Request-Id": requestId } });
    const body = await request.json(); const email = typeof body?.email === "string" ? body.email.trim().toLowerCase() : "";
    const address = trustedClientIp(request);
    const [emailLimit, ipLimit, aggregateLimit] = await Promise.all([
      checkCustomerRateLimit("verify-email", email || "invalid", 5, 3600000),
      address ? checkCustomerRateLimit("verify-ip", address, 30, 3600000) : Promise.resolve({ allowed: true, retryAfterSeconds: 0 }),
      checkCustomerRateLimit("verify-aggregate", "all", 100, 3600000),
    ]);
    const retryAfterSeconds = Math.max(emailLimit.retryAfterSeconds, ipLimit.retryAfterSeconds, aggregateLimit.retryAfterSeconds);
    if (!emailLimit.allowed || !ipLimit.allowed || !aggregateLimit.allowed) return NextResponse.json({ error: `Please try again in about ${Math.ceil(retryAfterSeconds / 60)} minute(s).`, requestId }, { status: 429, headers: { "Retry-After": String(retryAfterSeconds), "X-Request-Id": requestId, "Cache-Control": "no-store" } });
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return generic(requestId);
    const customer = await prisma.customer.findUnique({ where: { email }, select: { id: true, name: true, email: true, emailVerifiedAt: true } });
    if (!customer?.email || customer.emailVerifiedAt) return generic(requestId);
    const { token, tokenHash } = createCustomerToken(); const expiresAt = new Date(Date.now() + CUSTOMER_VERIFICATION_TTL_MS);
    await prisma.$transaction(async tx => { await tx.customerVerificationToken.updateMany({ where: { customerId: customer.id, usedAt: null }, data: { usedAt: new Date() } }); await tx.customerVerificationToken.create({ data: { customerId: customer.id, tokenHash, expiresAt } }); });
    try { await sendVerificationEmail(customer.email, customer.name, token); } catch (error) { await prisma.customerVerificationToken.updateMany({ where: { tokenHash, usedAt: null }, data: { usedAt: new Date() } }); console.error("customer_verification_email_delivery_failed", { requestId, category: "verification_email_delivery", name: error instanceof Error ? error.name : "UnknownError" }); }
    return generic(requestId);
  } catch (error) { console.error("customer_verification_resend_failed", { requestId, category: "resend_or_storage", name: error instanceof Error ? error.name : "UnknownError" }); return generic(requestId); }
}
