import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { getCurrentAdmin } from "@/lib/admin-auth";
import { validOrigin } from "@/lib/admin/origin";
import { readBoundedBody } from "@/lib/payments/request-guard-stream";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const categorySchema = z.object({
  name: z.string().trim().min(1).max(100),
}).strict();

export async function GET() {
  if (!await getCurrentAdmin()) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const existingItems = await prisma.ourGalleryItem.findMany({
    select: { category: true },
    distinct: ["category"],
  });

  for (const item of existingItems) {
    const name = item.category.trim();
    if (name) {
      await prisma.ourGalleryCategory.upsert({
        where: { name },
        create: { name },
        update: {},
      });
    }
  }

  const categories = await prisma.ourGalleryCategory.findMany({
    orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
  });

  return NextResponse.json({ categories }, {
    headers: { "Cache-Control": "no-store" },
  });
}

export async function POST(req: NextRequest) {
  if (!await getCurrentAdmin()) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (!validOrigin(req)) {
    return NextResponse.json({ error: "Invalid origin" }, { status: 403 });
  }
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

  const parsed = categorySchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Enter a valid category name." }, { status: 400 });
  }

  try {
    const category = await prisma.ourGalleryCategory.create({
      data: { name: parsed.data.name },
    });
    return NextResponse.json({ success: true, category }, { status: 201 });
  } catch (error) {
    console.error("[Our Gallery] Category creation failed:", error);

    if (
      typeof error === "object" &&
      error !== null &&
      "code" in error &&
      error.code === "P2002"
    ) {
      return NextResponse.json(
        { error: "This category already exists." },
        { status: 409 }
      );
    }

    return NextResponse.json(
      { error: "Category creation failed. Check the server terminal for details." },
      { status: 500 }
    );
  }
}
