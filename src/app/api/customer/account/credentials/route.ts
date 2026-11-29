import { hash } from "bcryptjs";
import { randomUUID } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getCurrentCustomer } from "@/lib/customer-auth";
import { createCustomerToken, CUSTOMER_VERIFICATION_TTL_MS, strongCustomerPassword } from "@/lib/customer-auth-core";
import { sendVerificationEmail } from "@/lib/customer-email";
import { customerRateAllowed } from "@/lib/customer-rate-limit";
import { isValidRequestOrigin } from "@/lib/request-origin";
import { prisma } from "@/lib/prisma";

export const runtime = "nodejs";

const schema = z.object({
  email: z.string().trim().email().max(191),
  password: z.string().max(128),
  confirmPassword: z.string().max(128),
}).refine(value => value.password === value.confirmPassword, { path: ["confirmPassword"] });

export async function POST(request: NextRequest) {
  if (!isValidRequestOrigin(request)) return NextResponse.json({ error: "Invalid request." }, { status: 400 });
  const customer = await getCurrentCustomer();
  if (!customer) return NextResponse.json({ error: "Sign in required." }, { status: 401 });
  if (!await customerRateAllowed("link-email", customer.id, 5, 60 * 60_000)) return NextResponse.json({ error: "Please wait before trying again." }, { status: 429 });

  let input: unknown;
  try {
    const raw = await request.text();
    if (raw.length > 4096) return NextResponse.json({ error: "Enter a valid email and password." }, { status: 413 });
    input = JSON.parse(raw);
  } catch { return NextResponse.json({ error: "Enter a valid email and password." }, { status: 400 }); }
  const parsed = schema.safeParse(input);
  if (!parsed.success || !strongCustomerPassword(parsed.data?.password ?? "")) return NextResponse.json({ error: "Use a valid email and matching password with 6 to 128 characters." }, { status: 400 });

  const email = parsed.data.email.toLowerCase();
  const { token, tokenHash } = createCustomerToken();
  const expiresAt = new Date(Date.now() + CUSTOMER_VERIFICATION_TTL_MS);
  try {
    const owner = await prisma.customer.findUnique({ where: { email }, select: { id: true } });
    if (owner && owner.id !== customer.id) return NextResponse.json({ error: "That email is already associated with another account." }, { status: 409 });

    const updated = await prisma.$transaction(async tx => {
      const current = await tx.customer.findUnique({ where: { id: customer.id }, select: { email: true } });
      if (!current) throw new Error("Customer account unavailable");
      const nextEmail = current.email ?? email;
      if (current.email && current.email !== email) throw new Error("Email is already linked. Contact support to change it securely.");
      const result = await tx.customer.update({
        where: { id: customer.id },
        data: { email: nextEmail, passwordHash: await hash(parsed.data.password, 12), ...(current.email ? {} : { emailVerifiedAt: null }) },
        select: { id: true, name: true, email: true, emailVerifiedAt: true },
      });
      if (!result.emailVerifiedAt) {
        await tx.customerVerificationToken.updateMany({ where: { customerId: customer.id, usedAt: null }, data: { usedAt: new Date() } });
        await tx.customerVerificationToken.create({ data: { customerId: customer.id, tokenHash, expiresAt } });
      }
      return result;
    });

    if (updated.emailVerifiedAt) return NextResponse.json({ success: true, verified: true, message: "Password saved. Your verified email is ready for sign-in." }, { headers: { "Cache-Control": "no-store" } });
    try { await sendVerificationEmail(updated.email!, updated.name, token); }
    catch {
      await prisma.customerVerificationToken.updateMany({ where: { tokenHash, usedAt: null }, data: { usedAt: new Date() } });
      return NextResponse.json({ error: "Your details were saved, but the verification email could not be sent. Please try again." }, { status: 502, headers: { "Cache-Control": "no-store" } });
    }
    return NextResponse.json({ success: true, verified: false, message: "Check your inbox to verify your email. Your password is ready after verification." }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    const code = error && typeof error === "object" && "code" in error && error.code === "P2002";
    if (code) return NextResponse.json({ error: "That email is already associated with another account." }, { status: 409 });
    const message = error instanceof Error ? error.message : "";
    if (message === "Email is already linked. Contact support to change it securely.") return NextResponse.json({ error: message }, { status: 409 });
    console.error("customer_credentials_link_failed", { requestId: randomUUID(), errorName: error instanceof Error ? error.name : "UnknownError" });
    return NextResponse.json({ error: "Unable to save email and password right now." }, { status: 503, headers: { "Cache-Control": "no-store" } });
  }
}
