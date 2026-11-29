import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getCurrentAdmin } from "@/lib/admin-auth";
import { isValidRequestOrigin } from "@/lib/request-origin";
import { readBoundedBody } from "@/lib/payments/request-guard-stream";
import { revalidatePath, revalidateTag } from "next/cache";
import { PUBLIC_STORE_SETTINGS_CACHE_TAG } from "@/lib/public-store-settings";
import {
  contactConfigurationSchema,
  resolveContactConfiguration,
} from "@/lib/contact-configuration";
import { z } from "zod";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX_BODY = 256 * 1024;

const phone = z.string().trim().max(30).refine(
  value => value === "" || (
    /^\+?[\d\s()-]+$/.test(value) &&
    value.replace(/\D/g, "").length >= 7 &&
    value.replace(/\D/g, "").length <= 15
  ),
  "Enter a valid phone number"
);

const schema = z.object({
  contactPhone: phone,
  whatsappNumber: phone,
  contactEmail: z.union([z.literal(""), z.email().max(191)]),
  configuration: contactConfigurationSchema,
}).strict();

export async function GET() {
  if (!(await getCurrentAdmin())) {
    return NextResponse.json(
      { error: "Unauthorized" },
      { status: 401 }
    );
  }

  try {
    const settings = await prisma.storeSettings.findUnique({
      where: { id: "primary" },
    });

    return NextResponse.json({
      contactPhone: settings?.contactPhone ?? "",
      whatsappNumber: settings?.whatsappNumber ?? "",
      contactEmail: settings?.contactEmail ?? "",
      configuration: resolveContactConfiguration(
        settings?.contactConfiguration,
        settings
      ),
    }, {
      headers: { "Cache-Control": "no-store" },
    });
  } catch (error) {
    console.error("Contact settings load failed", error);
    return NextResponse.json(
      { error: "Unable to load contact settings" },
      { status: 500 }
    );
  }
}

export async function PUT(request: NextRequest) {
  if (!(await getCurrentAdmin())) {
    return NextResponse.json(
      { error: "Unauthorized" },
      { status: 401 }
    );
  }

  if (!isValidRequestOrigin(request)) {
    return NextResponse.json(
      { error: "Invalid origin" },
      { status: 403 }
    );
  }

  if (!request.body) {
    return NextResponse.json(
      { error: "Request body required" },
      { status: 400 }
    );
  }

  const bounded = await readBoundedBody(
    request.body,
    MAX_BODY
  );

  if (!bounded.ok) {
    return NextResponse.json(
      { error: "Unable to read request" },
      { status: bounded.status }
    );
  }

  let body: unknown;

  try {
    body = JSON.parse(
      new TextDecoder().decode(bounded.body)
    );
  } catch {
    return NextResponse.json(
      { error: "Invalid JSON" },
      { status: 400 }
    );
  }

  const parsed = schema.safeParse(body);

  if (!parsed.success) {
    return NextResponse.json({
      error: "Invalid contact settings",
      issues: parsed.error.issues.map(issue => ({
        field: issue.path.join("."),
        message: issue.message,
      })),
    }, { status: 400 });
  }

  try {
    const data = {
      contactPhone: parsed.data.contactPhone,
      whatsappNumber: parsed.data.whatsappNumber,
      contactEmail: parsed.data.contactEmail,
      contactConfiguration: parsed.data.configuration,
    };

    await prisma.storeSettings.upsert({
      where: { id: "primary" },
      create: { id: "primary", ...data },
      update: data,
    });

    revalidateTag(
      PUBLIC_STORE_SETTINGS_CACHE_TAG,
      { expire: 0 }
    );

    revalidatePath("/", "layout");

    return NextResponse.json(
      { success: true },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (error) {
    console.error("Contact settings save failed", error);
    return NextResponse.json(
      { error: "Unable to save contact settings" },
      { status: 500 }
    );
  }
}
