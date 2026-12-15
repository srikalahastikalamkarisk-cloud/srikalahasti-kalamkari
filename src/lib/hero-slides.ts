import "server-only";
import { unstable_cache } from "next/cache";
import { prisma } from "@/lib/prisma";
import type { HeroMediaType, HeroSlide } from "@/data/hero-slides";

async function loadHomepageHeroSlides(): Promise<HeroSlide[]> {
  try {
    const records = await prisma.heroSlide.findMany({
      where: { enabled: true },
      select: {
        id: true,
        enabled: true,
        mediaType: true,
        desktopImage: true,
        mobileImage: true,
        desktopVideo: true,
        mobileVideo: true,
        videoUrl: true,
        desktopSourceUrl: true,
        mobileSourceUrl: true,
        posterImage: true,
        showText: true,
        showPrimaryButton: true,
        showSecondaryButton: true,
        eyebrow: true,
        title: true,
        highlight: true,
        description: true,
        primaryLabel: true,
        primaryHref: true,
        secondaryLabel: true,
        secondaryHref: true,
        duration: true,
        videoFallbackMs: true,
        soundControlsEnabled: true,
        initialMuted: true,
        transitionMs: true,
        animation: true,
        textPosition: true,
        overlayOpacity: true,
      },
      orderBy: [
        { sortOrder: "asc" },
        { createdAt: "asc" },
      ],
    });

    return records.map(slide => ({
        id: slide.id,
        enabled: slide.enabled,
        mediaType: slide.mediaType as HeroMediaType,
        desktopImage: slide.desktopImage,
        mobileImage: slide.mobileImage,
        desktopVideo: slide.desktopVideo ?? undefined,
        mobileVideo: slide.mobileVideo ?? undefined,
        videoUrl: slide.videoUrl ?? undefined,
        desktopSourceUrl: slide.desktopSourceUrl ?? undefined,
        mobileSourceUrl: slide.mobileSourceUrl ?? undefined,
        posterImage: slide.posterImage ?? undefined,
        showText: slide.showText,
        showPrimaryButton: slide.showPrimaryButton,
        showSecondaryButton: slide.showSecondaryButton,
        eyebrow: slide.eyebrow,
        title: slide.title,
        highlight: slide.highlight,
        description: slide.description,
        primaryLabel: slide.primaryLabel,
        primaryHref: slide.primaryHref,
        secondaryLabel: slide.secondaryLabel,
        secondaryHref: slide.secondaryHref,
        duration: slide.duration,
        videoFallbackMs: slide.videoFallbackMs,
        soundControlsEnabled: slide.soundControlsEnabled,
        initialMuted: slide.initialMuted,
        transitionMs: slide.transitionMs,
        animation: slide.animation as HeroSlide["animation"],
        textPosition: slide.textPosition as HeroSlide["textPosition"],
        overlayOpacity: slide.overlayOpacity,
      }));
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);

    console.error(`Homepage Hero Slider unavailable (${message}); rendering the neutral empty state.`);
    return [];
  }
}


export const HOMEPAGE_HERO_SLIDES_CACHE_TAG = "homepage-hero-slides";

export const getHomepageHeroSlides = unstable_cache(
  loadHomepageHeroSlides,
  ["homepage-hero-slides-v1"],
  { tags: [HOMEPAGE_HERO_SLIDES_CACHE_TAG], revalidate: 3600 }
);
