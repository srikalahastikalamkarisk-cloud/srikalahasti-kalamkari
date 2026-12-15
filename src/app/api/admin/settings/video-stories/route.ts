import { NextRequest, NextResponse } from "next/server";
import { revalidatePath, revalidateTag } from "next/cache";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { getCurrentAdmin } from "@/lib/admin-auth";
import { validOrigin } from "@/lib/admin/origin";
import { readBoundedBody } from "@/lib/payments/request-guard-stream";
import { PUBLIC_STORE_SETTINGS_CACHE_TAG } from "@/lib/public-store-settings";
import { HOMEPAGE_VIDEO_STORIES_CACHE_TAG } from "@/lib/video-stories";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const inputSchema = z.object({
  desktopEnabled: z.boolean(),
  mobileEnabled: z.boolean(),
}).strict();

export async function GET() {
  if (!await getCurrentAdmin()) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const settings = await prisma.storeSettings.findUnique({
    where: { id: "primary" },
    select: {
      desktopVideoStoriesEnabled: true,
      mobileVideoStoriesEnabled: true,
    },
  });

  return NextResponse.json({
    desktopEnabled: settings?.desktopVideoStoriesEnabled ?? true,
    mobileEnabled: settings?.mobileVideoStoriesEnabled ?? false,
  }, {
    headers: { "Cache-Control": "no-store" },
  });
}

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

  const bounded = await readBoundedBody(req.body, 1024);
  if (!bounded.ok) {
    return NextResponse.json({ error: "Invalid request" }, { status: bounded.status });
  }

  let body: unknown;
  try {
    body = JSON.parse(new TextDecoder().decode(bounded.body));
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }

  const parsed = inputSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid setting" }, { status: 400 });
  }

  const settings = await prisma.storeSettings.upsert({
    where: { id: "primary" },
    create: {
      id: "primary",
      desktopVideoStoriesEnabled: parsed.data.desktopEnabled,
      mobileVideoStoriesEnabled: parsed.data.mobileEnabled,
    },
    update: {
      desktopVideoStoriesEnabled: parsed.data.desktopEnabled,
      mobileVideoStoriesEnabled: parsed.data.mobileEnabled,
    },
    select: {
      desktopVideoStoriesEnabled: true,
      mobileVideoStoriesEnabled: true,
    },
  });

  revalidateTag(PUBLIC_STORE_SETTINGS_CACHE_TAG, { expire: 0 });
  revalidateTag(HOMEPAGE_VIDEO_STORIES_CACHE_TAG, { expire: 0 });
  revalidatePath("/", "page");

  return NextResponse.json({
    success: true,
    desktopEnabled: settings.desktopVideoStoriesEnabled,
    mobileEnabled: settings.mobileVideoStoriesEnabled,
  }, {
    headers: { "Cache-Control": "no-store" },
  });
}
