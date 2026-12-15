import type { Metadata } from "next";
import StorefrontHeader from "@/components/storefront-header";
import PremiumFooter from "@/components/premium-footer";
import OurGalleryPage from "@/components/our-gallery-page";
import { getHomepageOurGallery } from "@/lib/our-gallery";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Our Gallery | Srikalahasti Kalamkari",
  description: "Explore our Kalamkari photoshoots, collections and creative stories.",
};

export default async function GalleryPage() {
  const items = await getHomepageOurGallery();

  return (
    <>
      <StorefrontHeader />
      <OurGalleryPage items={items} />
      <PremiumFooter />
    </>
  );
}
