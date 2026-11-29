import { z } from "zod";
import { footerData } from "@/data/footer-data";
import { storeContact } from "@/data/store-contact";

const text = (max: number) => z.string().trim().max(max);

const httpsUrl = z.union([
  z.literal(""),
  z.url().max(2000).refine(
    value => value.startsWith("https://"),
    "Only HTTPS links are allowed"
  ),
]);

const phone = z.string().trim().max(30).refine(
  value => /^\+?[\d\s()-]+$/.test(value) &&
    value.replace(/\D/g, "").length >= 7 &&
    value.replace(/\D/g, "").length <= 15,
  "Enter a valid phone number"
);

export const contactConfigurationSchema = z.object({
  phones: z.array(phone).max(100),
  hours: text(300),
  gstin: text(30),
  gi: text(150),
  showGstin: z.boolean(),
  showGi: z.boolean(),
  stores: z.array(z.object({
    id: z.string().min(1).max(100),
    name: z.string().trim().min(1).max(150),
    address: text(2000),
    phones: z.array(phone).max(100),
    map: httpsUrl,
    hours: text(300),
    visible: z.boolean(),
  }).strict()).max(100),
  socials: z.array(z.object({
    id: z.string().min(1).max(100),
    name: z.string().trim().min(1).max(80),
    url: httpsUrl,
    visible: z.boolean(),
  }).strict()).max(100),
}).strict().superRefine((value, ctx) => {
  for (const key of ["stores", "socials"] as const) {
    const ids = value[key].map(item => item.id);
    if (new Set(ids).size !== ids.length) {
      ctx.addIssue({
        code: "custom",
        path: [key],
        message: "Duplicate item IDs are not allowed",
      });
    }
  }
});

export type ContactConfiguration =
  z.infer<typeof contactConfigurationSchema>;

type LegacySettings = {
  contactPhone?: string | null;
  address?: string | null;
  instagramUrl?: string | null;
  facebookUrl?: string | null;
  youtubeUrl?: string | null;
};

export function defaultContactConfiguration(
  settings?: LegacySettings | null
): ContactConfiguration {
  return {
    phones: [
      settings?.contactPhone?.trim() || footerData.phone,
    ],
    hours: `${footerData.hours} · Sunday: Closed`,
    gstin: footerData.gstin,
    gi: footerData.gi,
    showGstin: true,
    showGi: true,
    stores: footerData.stores.map((store, index) => ({
      id: index === 0 ? "srikalahasti" : "tirupati",
      name: store.name,
      address: index === 0 && settings?.address?.trim()
        ? settings.address.trim() : store.address,
      phones: [...(storeContact.stores[index]?.phones ?? [])],
      map: store.map,
      hours: `${footerData.hours} · Sunday: Closed`,
      visible: true,
    })),
    socials: [
      {
        id: "instagram",
        name: "Instagram",
        url: settings?.instagramUrl || footerData.instagram || "https://www.instagram.com/srikalahasti_kalamkari_offical/",
        visible: true,
      },
      {
        id: "youtube",
        name: "YouTube",
        url: settings?.youtubeUrl || footerData.youtube,
        visible: true,
      },
      {
        id: "facebook",
        name: "Facebook",
        url: settings?.facebookUrl || "",
        visible: true,
      },
    ],
  };
}

export function resolveContactConfiguration(
  value: unknown,
  settings?: LegacySettings | null
): ContactConfiguration {
  const parsed = contactConfigurationSchema.safeParse(value);

  if (parsed.success) return parsed.data;

  return defaultContactConfiguration(settings);
}
