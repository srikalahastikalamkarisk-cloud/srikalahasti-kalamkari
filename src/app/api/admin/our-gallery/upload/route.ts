import { NextRequest, NextResponse } from "next/server";
import { getCurrentAdmin } from "@/lib/admin-auth";
import { mediaStorageRoot } from "@/lib/admin/media-storage";
import { createPersistentImageUploadHandler } from "@/lib/admin/persistent-image-upload";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const uploadHandler = createPersistentImageUploadHandler({
  area: "our-gallery-images",
  getCurrentAdmin,
  getStorageRoot: mediaStorageRoot,
});

export async function POST(req: NextRequest) {
  const response = await uploadHandler(req);

  if (!response.ok) return response;

  const data = await response.json();

  if (typeof data.filename === "string") {
    data.image = `/api/media/our-gallery/${data.filename}`;
  }

  return NextResponse.json(data, {
    status: response.status,
    headers: { "Cache-Control": "no-store" },
  });
}
