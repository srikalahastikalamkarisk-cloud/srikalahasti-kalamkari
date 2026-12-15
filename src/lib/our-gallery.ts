import { prisma } from "@/lib/prisma";

export type HomepageOurGalleryItem = {
  id: string;
  mediaType: "image" | "video";
  mediaUrl: string;
  posterImage?: string;
  title: string;
  description?: string;
  category: string;
};

export async function getHomepageOurGallery(): Promise<HomepageOurGalleryItem[]> {
  const settings = await prisma.storeSettings.findUnique({
    where: { id: "primary" },
    select: { ourGalleryEnabled: true },
  });

  if (!settings?.ourGalleryEnabled) return [];

  const items = await prisma.ourGalleryItem.findMany({
    where: { enabled: true },
    orderBy: [{ sortOrder: "asc" }, { createdAt: "desc" }],
    select: {
      id: true,
      mediaType: true,
      mediaUrl: true,
      posterImage: true,
      title: true,
      description: true,
      category: true,
    },
  });

  return items.map(item => ({
    ...item,
    mediaType: item.mediaType === "video" ? "video" : "image",
    posterImage: item.posterImage || undefined,
    description: item.description || undefined,
  }));
}
