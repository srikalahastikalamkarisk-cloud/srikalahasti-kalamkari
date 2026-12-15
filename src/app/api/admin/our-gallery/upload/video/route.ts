import { randomUUID } from "node:crypto";
import { mkdir, realpath, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { NextRequest, NextResponse } from "next/server";
import { getCurrentAdmin } from "@/lib/admin-auth";
import { validOrigin } from "@/lib/admin/origin";
import { mediaStorageRoot } from "@/lib/admin/media-storage";

export const runtime = "nodejs";

const MAX_SIZE = 100 * 1024 * 1024;
const FORMATS: Record<string, string> = {
  ".mp4": "video/mp4",
  ".webm": "video/webm",
  ".mov": "video/quicktime",
  ".m4v": "video/x-m4v",
  ".mkv": "video/x-matroska",
  ".avi": "video/x-msvideo",
  ".ogv": "video/ogg",
  ".3gp": "video/3gpp",
};

export async function POST(req: NextRequest) {
  if (!await getCurrentAdmin()) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!validOrigin(req)) return NextResponse.json({ error: "Invalid origin" }, { status: 403 });

  const length = Number(req.headers.get("content-length"));
  if (!Number.isFinite(length) || length < 1 || length > MAX_SIZE + 1024 * 1024) {
    return NextResponse.json({ error: "Video must be 100 MB or smaller" }, { status: 413 });
  }

  try {
    const form = await req.formData();
    const file = form.get("file");
    if (!(file instanceof File) || file.size < 1 || file.size > MAX_SIZE) {
      return NextResponse.json({ error: "Select a video up to 100 MB" }, { status: 413 });
    }

    const extension = path.extname(file.name).toLowerCase();
    const mime = FORMATS[extension];
    if (!mime || (file.type && file.type !== mime && !(extension === ".m4v" && file.type === "video/mp4"))) {
      return NextResponse.json({ error: "Unsupported video format" }, { status: 400 });
    }

    const root = await mediaStorageRoot();
    const directory = path.join(root, "our-gallery-videos");
    await mkdir(directory, { recursive: true, mode: 0o750 });
    const resolved = await realpath(directory);
    if (!resolved.startsWith(`${root}${path.sep}`)) {
      return NextResponse.json({ error: "Invalid storage path" }, { status: 500 });
    }

    const filename = `${randomUUID()}${extension}`;
    const bytes = Buffer.from(await file.arrayBuffer());
    if (bytes.byteLength !== file.size) return NextResponse.json({ error: "Upload incomplete" }, { status: 400 });

    await writeFile(path.join(resolved, filename), bytes, { flag: "wx", mode: 0o640 });
    return NextResponse.json({
      success: true,
      mediaUrl: `/api/media/our-gallery/${filename}`,
      filename,
      size: file.size,
      mime,
    }, { status: 201 });
  } catch {
    return NextResponse.json({ error: "Video upload failed" }, { status: 500 });
  }
}
