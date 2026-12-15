import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { Prisma } from "@/generated/prisma/client";
import { getCurrentAdmin } from "@/lib/admin-auth";
import { validOrigin } from "@/lib/admin/origin";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type BillingItem = {
  productName: string;
  productSku: string | null;
  hsnCode: string | null;
  quantity: number;
  unitPrice: number;
};


type Context = { params: Promise<{ id: string }> };

export async function PUT(req: NextRequest, { params }: Context) {
  const admin = await getCurrentAdmin();
  if (!admin) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!validOrigin(req)) return NextResponse.json({ error: "Invalid origin" }, { status: 403 });

  const { id } = await params;
  const body = await req.json().catch(() => null);

  if (!body || !Array.isArray(body.items) || body.items.length === 0) {
    return NextResponse.json({ error: "Add at least one bill item" }, { status: 400 });
  }

  const items: BillingItem[] = body.items.map((item: unknown): BillingItem => {
    const row = item && typeof item === "object"
      ? item as Record<string, unknown>
      : {};
    return {
    productName: String(row.name || "").trim().slice(0, 255),
    productSku: row.sku ? String(row.sku).slice(0, 100) : null,
    hsnCode: row.hsn ? String(row.hsn).slice(0, 32) : null,
    quantity: Number(row.quantity),
    unitPrice: Number(row.price),
    };
  });

  if (items.some((i) =>
    !i.productName || !Number.isFinite(i.quantity) || i.quantity <= 0 ||
    !Number.isFinite(i.unitPrice) || i.unitPrice < 0
  )) {
    return NextResponse.json({ error: "Check product names, quantities and prices" }, { status: 400 });
  }

  const subtotal = items.reduce((sum: number, i) => sum + i.quantity * i.unitPrice, 0);
  const discountType = body.discountType === "AMOUNT" ? "AMOUNT" : "PERCENT";
  const discountValue = Math.max(0, Number(body.discountValue) || 0);
  const discountAmount = Math.min(
    subtotal,
    discountType === "PERCENT"
      ? subtotal * Math.min(discountValue, 100) / 100
      : discountValue
  );
  const taxable = subtotal - discountAmount;
  const gstRate = Math.max(0, Math.min(100, Number(body.gstRate) || 0));
  const gstAmount = body.gstInclusive
    ? (gstRate ? taxable - taxable / (1 + gstRate / 100) : 0)
    : taxable * gstRate / 100;
  const totalAmount = body.gstInclusive ? taxable : taxable + gstAmount;

  try {
    const existing = await prisma.billingInvoice.findUnique({ where: { id } });
    if (!existing) return NextResponse.json({ error: "Invoice not found" }, { status: 404 });

    const invoice = await prisma.$transaction(async tx => {
      await tx.billingInvoiceItem.deleteMany({ where: { invoiceId: id } });

      return tx.billingInvoice.update({
        where: { id },
        data: {
          customerName: String(body.customerName || "").trim() || null,
          customerPhone: String(body.customerPhone || "").trim() || null,
          subtotal: new Prisma.Decimal(subtotal.toFixed(2)),
          discountType,
          discountValue: new Prisma.Decimal(discountValue.toFixed(2)),
          discountAmount: new Prisma.Decimal(discountAmount.toFixed(2)),
          gstRate: new Prisma.Decimal(gstRate.toFixed(2)),
          gstAmount: new Prisma.Decimal(gstAmount.toFixed(2)),
          totalAmount: new Prisma.Decimal(totalAmount.toFixed(2)),
          paymentMethod: String(body.paymentMethod || "CASH").slice(0, 32),
          paymentStatus: String(body.paymentStatus || "PAID").slice(0, 24),
          amountPaid: new Prisma.Decimal((Number(body.amountPaid) || totalAmount).toFixed(2)),
          notes: body.notes ? String(body.notes).slice(0, 2000) : null,
          themeId: String(body.themeId || existing.themeId).slice(0, 100),
          shopName: String(body.shopName || existing.shopName).slice(0, 191),
          shopGstin: body.shopGstin ? String(body.shopGstin).slice(0, 32) : null,
          shopPhone: body.shopPhone ? String(body.shopPhone).slice(0, 32) : null,
          shopAddress: body.shopAddress ? String(body.shopAddress).slice(0, 2000) : null,
          shopLogoUrl: body.shopLogoUrl ? String(body.shopLogoUrl).slice(0, 2000) : null,
          items: {
            create: items.map((i) => ({
              productName: i.productName,
              productSku: i.productSku,
              hsnCode: i.hsnCode,
              quantity: new Prisma.Decimal(i.quantity.toFixed(3)),
              unitPrice: new Prisma.Decimal(i.unitPrice.toFixed(2)),
              totalPrice: new Prisma.Decimal((i.quantity * i.unitPrice).toFixed(2)),
            })),
          },
        },
        include: { items: true },
      });
    });

    return NextResponse.json({ success: true, invoice });
  } catch (error) {
    console.error("Manual invoice update failed", error);
    return NextResponse.json({ error: "Unable to update invoice" }, { status: 500 });
  }
}

export async function DELETE(req: NextRequest, { params }: Context) {
  const admin = await getCurrentAdmin();
  if (!admin) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!validOrigin(req)) return NextResponse.json({ error: "Invalid origin" }, { status: 403 });

  const { id } = await params;

  try {
    await prisma.billingInvoice.delete({ where: { id } });
    return NextResponse.json({ success: true });
  } catch (error) {
    console.error("Manual invoice delete failed", error);
    return NextResponse.json({ error: "Invoice not found or unable to delete" }, { status: 404 });
  }
}
