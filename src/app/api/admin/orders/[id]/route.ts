import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getCurrentAdmin } from "@/lib/admin-auth";
import { validOrigin } from "@/lib/admin/origin";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

function fail(error: string, status: number) {
  return NextResponse.json({ error }, { status });
}

export async function DELETE(req: NextRequest, context: Context) {
  const admin = await getCurrentAdmin();
  if (!admin) return fail("Unauthorized", 401);
  if (!validOrigin(req)) return fail("Invalid origin", 403);

  const { id } = await context.params;
  if (!id || id.length > 191) return fail("Invalid order ID", 400);

  try {
    const result = await prisma.$transaction(async tx => {
      const locked = await tx.$queryRaw<Array<{ id: string }>>`
        SELECT id FROM \`Order\` WHERE id = ${id} FOR UPDATE
      `;
      if (!locked.length) return "MISSING" as const;

      const order = await tx.order.findUnique({
        where: { id },
        select: { id: true, orderStatus: true, createdAt: true, orderNumber: true },
      });
      if (!order) return "MISSING" as const;

      const tenDaysAgo = new Date(Date.now() - 10 * 24 * 60 * 60 * 1000);
      const eligible =
        order.orderStatus === "DELIVERED" ||
        order.createdAt <= tenDaysAgo;

      if (!eligible) return "TOO_EARLY" as const;

      // PaymentAttempt has onDelete: Restrict, so remove dependent attempts
      // inside the same transaction before deleting the order.
      await tx.paymentAttempt.deleteMany({ where: { orderId: id } });
      await tx.order.delete({ where: { id } });

      return { kind: "DELETED" as const, orderNumber: order.orderNumber };
    }, {
      isolationLevel: "ReadCommitted",
      maxWait: 10000,
      timeout: 30000,
    });

    if (result === "MISSING") return fail("Order not found", 404);
    if (result === "TOO_EARLY") {
      return fail("This order can be deleted after 10 days from placement, unless it is delivered.", 409);
    }

    return NextResponse.json({
      success: true,
      orderNumber: result.orderNumber,
    });
  } catch (error) {
    console.error("Admin order deletion failed", error);
    return fail("Unable to delete order. Check related records and try again.", 500);
  }
}
