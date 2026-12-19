import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { getCurrentAdmin } from "@/lib/admin-auth";
import { validOrigin } from "@/lib/admin/origin";

const schema = z.object({ id: z.string().optional(), name: z.string().trim().min(1).max(120), parentId: z.string().nullable().optional(), action: z.enum(["create", "rename", "delete"]) });


async function ensureFolder(name: string, parentId: string | null) {
  let folder = await prisma.mediaFolder.findFirst({
    where: { name, parentId },
    select: { id: true },
  });

  if (!folder) {
    try {
      folder = await prisma.mediaFolder.create({
        data: { name, parentId },
        select: { id: true },
      });
    } catch {
      folder = await prisma.mediaFolder.findFirst({
        where: { name, parentId },
        select: { id: true },
      });
    }
  }

  if (!folder) throw new Error("Unable to create folder: " + name);
  return folder.id;
}

async function ensureStandardFolders() {
  const names = [
    "Products",
    "Product Categories",
    "Hero Sliders",
    "About Kalamkari",
    "About Page",
    "Our Gallery",
    "Video Stories",
    "Customer Reviews",
    "Customer Gallery",
  ];

  const roots = new Map<string, string>();

  for (const name of names) {
    roots.set(name, await ensureFolder(name, null));
  }

  const settings = await ensureFolder("Website Settings", null);
  await ensureFolder("Logo", settings);
  await ensureFolder("Favicon", settings);

  const categories = await prisma.category.findMany({
    select: { id: true, name: true, parentId: true },
    orderBy: { name: "asc" },
  });

  const categoryFolders = new Map<string, string>();
  const pending = [...categories];

  while (pending.length) {
    let progress = false;

    for (let i = pending.length - 1; i >= 0; i--) {
      const category = pending[i];
      const parent = category.parentId
        ? categoryFolders.get(category.parentId)
        : roots.get("Products");

      if (!parent) continue;

      categoryFolders.set(
        category.id,
        await ensureFolder(category.name, parent)
      );

      pending.splice(i, 1);
      progress = true;
    }

    if (!progress) break;
  }
}

export async function GET() {
  if (!await getCurrentAdmin()) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  try {
    await ensureStandardFolders();
    const folders = await prisma.mediaFolder.findMany({
      orderBy: { name: "asc" },
      include: { _count: { select: { assets: true, children: true } } },
    });
    return NextResponse.json({ folders });
  } catch {
    return NextResponse.json(
      { error: "Unable to initialize or load media folders" },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  if (!await getCurrentAdmin()) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!validOrigin(req)) return NextResponse.json({ error: "Invalid origin" }, { status: 403 });
  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Invalid folder details" }, { status: 400 });
  const { id, name, parentId, action } = parsed.data;
  try {
    if (action === "create") return NextResponse.json({ folder: await prisma.mediaFolder.create({ data: { name, parentId: parentId ?? null } }), success: true }, { status: 201 });
    if (!id) return NextResponse.json({ error: "Folder ID is required" }, { status: 400 });
    if (action === "rename") return NextResponse.json({ folder: await prisma.mediaFolder.update({ where: { id }, data: { name } }), success: true });
    const [children, assets] = await Promise.all([prisma.mediaFolder.count({ where: { parentId: id } }), prisma.mediaAsset.count({ where: { folderId: id } })]);
    if (children || assets) return NextResponse.json({ error: "Move or remove this folder's contents first" }, { status: 409 });
    await prisma.mediaFolder.delete({ where: { id } });
    return NextResponse.json({ success: true });
  } catch { return NextResponse.json({ error: "Folder operation failed" }, { status: 409 }); }
}
