import { detectExtendedImage } from "./extended-image-format";
import { createHash, randomUUID } from "node:crypto";
import { isValidRequestOrigin } from "@/lib/request-origin";
import { writeFile, unlink } from "node:fs/promises";
import path from "node:path";
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import type { MediaStorageArea } from "./media-storage";

const MAX_SIZE = 20 * 1024 * 1024;

const formats = {
  jpeg: { ext: "jpg", mime: "image/jpeg" },
  png: { ext: "png", mime: "image/png" },
  webp: { ext: "webp", mime: "image/webp" },
} as const;

function detectFormat(bytes: Uint8Array) {
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return formats.jpeg;
  if (bytes.length >= 8 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47 && bytes[4] === 0x0d && bytes[5] === 0x0a && bytes[6] === 0x1a && bytes[7] === 0x0a) return formats.png;
  if (bytes.length >= 12 && String.fromCharCode(...bytes.slice(0, 4)) === "RIFF" && String.fromCharCode(...bytes.slice(8, 12)) === "WEBP") return formats.webp;
  return null;
}

async function ensureFolder(name: string, parentId: string | null = null) {
  const existing = await prisma.mediaFolder.findFirst({
    where: { name, parentId },
    select: { id: true },
  });

  if (existing) return existing.id;

  try {
    const created = await prisma.mediaFolder.create({
      data: { name, parentId },
      select: { id: true },
    });
    return created.id;
  } catch (error) {
    const retry = await prisma.mediaFolder.findFirst({
      where: { name, parentId },
      select: { id: true },
    });
    if (retry) return retry.id;
    throw error;
  }
}

async function ensureFolderPath(names: string[]) {
  let parentId: string | null = null;

  for (const name of names) {
    parentId = await ensureFolder(name, parentId);
  }

  return parentId;
}

export function createPersistentImageUploadHandler(options: {
  area: "products" | "categories" | "our-gallery-images";
  getCurrentAdmin: () => Promise<unknown>;
  getStorageRoot: () => Promise<string>;
  createId?: () => string;
}) {
  const createId = options.createId ?? randomUUID;

  return async function POST(req: NextRequest) {
    if (!await options.getCurrentAdmin()) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    if (!isValidRequestOrigin(req)) {
      return NextResponse.json({ error: "Invalid origin" }, { status: 403 });
    }

    const contentLength = Number(req.headers.get("content-length"));
    if (!Number.isFinite(contentLength) || contentLength <= 0 || contentLength > MAX_SIZE + 1024 * 1024) {
      return NextResponse.json({ error: "Image must be 20 MB or smaller" }, { status: 413 });
    }

    const form = await req.formData().catch(() => null);

    if (!form) {
      return NextResponse.json({ error: "Invalid upload form" }, { status: 400 });
    }

    const file = form.get("file");

    if (!(file instanceof File)) {
      return NextResponse.json({ error: "Select an image file" }, { status: 400 });
    }

    if (file.size === 0 || file.size > MAX_SIZE) {
      return NextResponse.json({ error: "Image must be between 1 byte and 20 MB" }, { status: 413 });
    }

    const bytes = new Uint8Array(await file.arrayBuffer());
    const format = detectFormat(bytes) ?? detectExtendedImage(bytes);

    if (!format || file.type !== format.mime) {
      return NextResponse.json({ error: "Only valid JPG, PNG, WebP, TIFF and AVIF images are allowed" }, { status: 400 });
    }

    let folderId: string | null = null;

    try {
      if (options.area === "products") {
        const categoryId = form.get("categoryId");

        if (typeof categoryId !== "string" || !categoryId.trim()) {
          return NextResponse.json(
            { error: "Select a product category before uploading images." },
            { status: 400 }
          );
        }

        const category = await prisma.category.findUnique({
          where: { id: categoryId },
          select: {
            name: true,
            parent: { select: { name: true } },
          },
        });

        if (!category) {
          return NextResponse.json({ error: "Selected category was not found." }, { status: 400 });
        }

        folderId = await ensureFolderPath([
          "Products",
          ...(category.parent ? [category.parent.name] : []),
          category.name,
        ]);
      } else if (options.area === "categories") {
        folderId = await ensureFolderPath(["Product Categories"]);
      } else {
        folderId = await ensureFolderPath(["Our Gallery"]);
      }

      const root = await options.getStorageRoot();
      const filename = `${createId()}.${format.ext}`;
      const filePath = path.join(/*turbopackIgnore: true*/ root, options.area, filename);
      const checksum = createHash("sha256").update(bytes).digest("hex");

      await writeFile(filePath, bytes, { flag: "wx", mode: 0o640 });

      try {
        await prisma.mediaAsset.create({
          data: {
            storageKey: filename,
            area: options.area,
            filename: file.name.slice(0, 255) || filename,
            mimeType: format.mime,
            sizeBytes: bytes.byteLength,
            checksum,
            folderId,
          },
        });
      } catch (error) {
        await unlink(filePath).catch(() => undefined);
        throw error;
      }

      return NextResponse.json({
        success: true,
        image: `/api/media/${options.area}/${filename}`,
        filename,
        size: bytes.byteLength,
        originalSize: bytes.byteLength,
        optimized: false,
        format: format.ext,
      }, { status: 201 });
    } catch (error) {
      console.error(`${options.area} image upload failed`, error);
      return NextResponse.json({ error: "Unable to upload image" }, { status: 500 });
    }
  };
}

export type PersistentImageArea = Extract<
  MediaStorageArea,
  "products" | "categories" | "our-gallery-images"
>;
