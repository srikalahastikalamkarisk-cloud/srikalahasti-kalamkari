import { NextResponse } from "next/server";
import { getCurrentCustomer } from "@/lib/customer-auth";
import { MOBILE_CUSTOMER_NAME_PLACEHOLDER } from "@/lib/customer-auth-core";
export const dynamic = "force-dynamic";
export async function GET() {
  const customer = await getCurrentCustomer();
  if (!customer) return NextResponse.json({ customer: null }, { status: 401, headers: { "Cache-Control": "no-store" } });
  return NextResponse.json({ customer: { ...customer, name: customer.name === MOBILE_CUSTOMER_NAME_PLACEHOLDER ? "" : customer.name } }, { headers: { "Cache-Control": "no-store" } });
}
