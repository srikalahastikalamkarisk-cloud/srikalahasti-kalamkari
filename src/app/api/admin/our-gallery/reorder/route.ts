import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { getCurrentAdmin } from "@/lib/admin-auth";
import { validOrigin } from "@/lib/admin/origin";
import { readBoundedBody } from "@/lib/payments/request-guard-stream";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const schema = z.object({
  items: z.array(z.object({
    id: z.string().min(1).max(191),
    sortOrder: z.number().int().min(0).max(100000),
  }).strict()).min(1).max(500),
}).strict();

export async function PATCH(req: NextRequest) {
  if (!await getCurrentAdmin()) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (!validOrigin(req)) {
    return NextResponse.json({ error: "Invalid origin" }, { status: 403 });
  }
  if (!req.body) {
    return NextResponse.json({ error: "Missing body" }, { status: 400 });
  }

  const bounded = await readBoundedBody(req.body, 64 * 1024);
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
    return NextResponse.json({ error: "Invalid item order." }, { status: 400 });
  }

  const ids = parsed.data.items.map(item => item.id);
  if (new Set(ids).size !== ids.length) {
    return NextResponse.json({ error: "Duplicate gallery item IDs." }, { status: 400 });
  }

  await prisma.$transaction(
    parsed.data.items.map(item =>
      prisma.ourGalleryItem.update({
        where: { id: item.id },
        data: { sortOrder: item.sortOrder },
      })
    )
  );

  return NextResponse.json({ success: true });
}
