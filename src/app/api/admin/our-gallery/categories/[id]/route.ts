import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { getCurrentAdmin } from "@/lib/admin-auth";
import { validOrigin } from "@/lib/admin/origin";
import { readBoundedBody } from "@/lib/payments/request-guard-stream";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const schema = z.object({
  name: z.string().trim().min(1).max(100),
}).strict();

type Context = { params: Promise<{ id: string }> };

export async function PATCH(req: NextRequest, { params }: Context) {
  if (!await getCurrentAdmin()) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (!validOrigin(req)) {
    return NextResponse.json({ error: "Invalid origin" }, { status: 403 });
  }

  const { id } = await params;
  if (!req.body) {
    return NextResponse.json({ error: "Missing body" }, { status: 400 });
  }

  const bounded = await readBoundedBody(req.body, 2048);
  if (!bounded.ok) {
    return NextResponse.json({ error: "Request too large" }, { status: bounded.status });
  }

  let body: unknown;
  try {
    body = JSON.parse(new TextDecoder().decode(bounded.body));
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }

  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Enter a valid category name." }, { status: 400 });
  }

  try {
    const category = await prisma.$transaction(async (tx) => {
      const current = await tx.ourGalleryCategory.findUnique({ where: { id } });
      if (!current) throw new Error("NOT_FOUND");

      await tx.ourGalleryItem.updateMany({
        where: { category: current.name },
        data: { category: parsed.data.name },
      });

      return tx.ourGalleryCategory.update({
        where: { id },
        data: { name: parsed.data.name },
      });
    });

    return NextResponse.json({ success: true, category });
  } catch (error) {
    if (error instanceof Error && error.message === "NOT_FOUND") {
      return NextResponse.json({ error: "Category not found." }, { status: 404 });
    }
    return NextResponse.json({ error: "This category name may already exist." }, { status: 409 });
  }
}

export async function DELETE(req: NextRequest, { params }: Context) {
  if (!await getCurrentAdmin()) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (!validOrigin(req)) {
    return NextResponse.json({ error: "Invalid origin" }, { status: 403 });
  }

  const { id } = await params;
  const category = await prisma.ourGalleryCategory.findUnique({ where: { id } });
  if (!category) {
    return NextResponse.json({ error: "Category not found." }, { status: 404 });
  }

  const itemCount = await prisma.ourGalleryItem.count({
    where: { category: category.name },
  });

  if (itemCount > 0) {
    return NextResponse.json({
      error: `This category contains ${itemCount} gallery item(s). Move them to another category before deleting.`,
    }, { status: 409 });
  }

  await prisma.ourGalleryCategory.delete({ where: { id } });
  return NextResponse.json({ success: true });
}
