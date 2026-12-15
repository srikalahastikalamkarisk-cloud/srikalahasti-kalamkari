import { NextRequest, NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { getCurrentAdmin } from "@/lib/admin-auth";
import { validOrigin } from "@/lib/admin/origin";
import { readBoundedBody } from "@/lib/payments/request-guard-stream";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const itemSchema = z.object({
  mediaType: z.enum(["image", "video"]),
  mediaUrl: z.string().min(1).max(1000),
  posterImage: z.string().max(1000).optional().default(""),
  title: z.string().trim().min(1).max(191),
  description: z.string().max(2000).optional().default(""),
  category: z.preprocess(
    value => typeof value === "string" && value.trim() ? value : "Gallery",
    z.string().trim().min(1).max(100),
  ),
  enabled: z.boolean(),
  sortOrder: z.number().int().min(0).max(100000),
}).strict();

function refreshGallery() {
  revalidatePath("/", "layout");
  revalidatePath("/gallery");
}

export async function GET() {
  if (!await getCurrentAdmin()) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const items = await prisma.ourGalleryItem.findMany({
    orderBy: [{ sortOrder: "asc" }, { createdAt: "desc" }],
  });

  return NextResponse.json({ items }, {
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

  const bounded = await readBoundedBody(req.body, 16 * 1024);
  if (!bounded.ok) {
    return NextResponse.json({ error: "Request too large" }, { status: bounded.status });
  }

  let body: unknown;
  try {
    body = JSON.parse(new TextDecoder().decode(bounded.body));
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }

  const parsed = itemSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid gallery item details" }, { status: 400 });
  }

  const item = await prisma.ourGalleryItem.create({
    data: {
      ...parsed.data,
      posterImage: parsed.data.posterImage || null,
      description: parsed.data.description || null,
    },
  });

  refreshGallery();
  return NextResponse.json({ success: true, item }, { status: 201 });
}
