import { NextRequest, NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { getCurrentAdmin } from "@/lib/admin-auth";
import { validOrigin } from "@/lib/admin/origin";
import { readBoundedBody } from "@/lib/payments/request-guard-stream";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

const schema = z.object({
  mediaType: z.enum(["image", "video"]),
  mediaUrl: z.string().min(1).max(1000),
  posterImage: z.string().max(1000).optional().default(""),
  title: z.string().trim().min(1).max(191),
  description: z.string().max(2000).optional().default(""),
  category: z.string().trim().min(1).max(100),
  enabled: z.boolean(),
  sortOrder: z.number().int().min(0).max(100000),
}).strict();

export async function PATCH(req: NextRequest, context: Context) {
  if (!await getCurrentAdmin()) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!validOrigin(req)) return NextResponse.json({ error: "Invalid origin" }, { status: 403 });

  const { id } = await context.params;
  if (!id || id.length > 191) return NextResponse.json({ error: "Invalid ID" }, { status: 400 });
  if (!req.body) return NextResponse.json({ error: "Missing body" }, { status: 400 });

  const bounded = await readBoundedBody(req.body, 16 * 1024);
  if (!bounded.ok) return NextResponse.json({ error: "Request too large" }, { status: bounded.status });

  let body: unknown;
  try { body = JSON.parse(new TextDecoder().decode(bounded.body)); }
  catch { return NextResponse.json({ error: "Invalid JSON" }, { status: 400 }); }

  const parsed = schema.safeParse(body);
  if (!parsed.success) return NextResponse.json({ error: "Invalid gallery item details" }, { status: 400 });

  try {
    const item = await prisma.ourGalleryItem.update({
      where: { id },
      data: {
        ...parsed.data,
        posterImage: parsed.data.posterImage || null,
        description: parsed.data.description || null,
      },
    });
    revalidatePath("/", "layout");
    revalidatePath("/gallery");
    return NextResponse.json({ success: true, item });
  } catch {
    return NextResponse.json({ error: "Gallery item not found" }, { status: 404 });
  }
}

export async function DELETE(req: NextRequest, context: Context) {
  if (!await getCurrentAdmin()) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!validOrigin(req)) return NextResponse.json({ error: "Invalid origin" }, { status: 403 });

  const { id } = await context.params;
  if (!id || id.length > 191) return NextResponse.json({ error: "Invalid ID" }, { status: 400 });

  try {
    await prisma.ourGalleryItem.delete({ where: { id } });
    revalidatePath("/", "layout");
    revalidatePath("/gallery");
    return NextResponse.json({ success: true });
  } catch {
    return NextResponse.json({ error: "Gallery item not found" }, { status: 404 });
  }
}
