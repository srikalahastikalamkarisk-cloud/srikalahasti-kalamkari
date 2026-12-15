import { NextRequest, NextResponse } from "next/server";
import { open, realpath, lstat } from "node:fs/promises";
import path from "node:path";
import { mediaStorageRoot } from "@/lib/admin/media-storage";
import { parseVideoByteRange, readableToCancellableWebStream } from "@/lib/media/video-stream";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const VIDEO_MIME: Record<string, string> = {
  mp4: "video/mp4",
  webm: "video/webm",
  mov: "video/quicktime",
  m4v: "video/x-m4v",
  mkv: "video/x-matroska",
  avi: "video/x-msvideo",
  ogv: "video/ogg",
  "3gp": "video/3gpp",
};

const IMAGE_MIME: Record<string, string> = {
  jpg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
};

type Context = { params: Promise<{ filename: string }> };

export async function GET(req: NextRequest, context: Context) {
  const { filename } = await context.params;
  const match = /^([a-f0-9-]{36})\.([a-z0-9]+)$/.exec(filename);
  if (!match) return new NextResponse(null, { status: 404 });

  const extension = match[2];
  const isVideo = Object.hasOwn(VIDEO_MIME, extension);
  const mime = (isVideo ? VIDEO_MIME : IMAGE_MIME)[extension];
  if (!mime) return new NextResponse(null, { status: 404 });

  let handle: Awaited<ReturnType<typeof open>> | undefined;

  try {
    const root = await mediaStorageRoot();
    const area = isVideo ? "our-gallery-videos" : "our-gallery-images";
    const directory = await realpath(path.join(root, area));
    const target = path.resolve(directory, filename);
    if (!target.startsWith(`${directory}${path.sep}`)) return new NextResponse(null, { status: 404 });

    const entry = await lstat(target);
    if (!entry.isFile() || entry.isSymbolicLink() || (entry.mode & 0o022) !== 0) {
      return new NextResponse(null, { status: 404 });
    }

    handle = await open(target, "r");
    const info = await handle.stat();
    if (!info.isFile() || info.size < 1) {
      await handle.close();
      handle = undefined;
      return new NextResponse(null, { status: 404 });
    }

    const headers = {
      "Content-Type": mime,
      "Cache-Control": "public, max-age=31536000, immutable",
      "X-Content-Type-Options": "nosniff",
      ...(isVideo ? { "Accept-Ranges": "bytes" } : {}),
    };

    if (!isVideo) {
      const bytes = await handle.readFile();
      await handle.close();
      handle = undefined;
      return new NextResponse(bytes, { headers });
    }

    const range = parseVideoByteRange(req.headers.get("range"), info.size);
    if (!range) {
      await handle.close();
      handle = undefined;
      return new NextResponse(null, {
        status: 416,
        headers: { ...headers, "Content-Range": `bytes */${info.size}` },
      });
    }

    const { start, end, status } = range;
    const stream = handle.createReadStream({ start, end, autoClose: true });
    handle = undefined;

    const responseHeaders: Record<string, string> = {
      ...headers,
      "Content-Length": String(end - start + 1),
    };
    if (status === 206) responseHeaders["Content-Range"] = `bytes ${start}-${end}/${info.size}`;

    return new NextResponse(readableToCancellableWebStream(stream), {
      status,
      headers: responseHeaders,
    });
  } catch {
    if (handle) await handle.close().catch(() => undefined);
    return new NextResponse(null, { status: 404 });
  }
}
