# Mobile performance and media handling changes

## What changed

- The heritage intro is mounted only on the home page, not every route.
- The intro is skipped on mobile so the home page content is not held behind a full-screen animation.
- The hero image is emitted as a discoverable responsive `<picture>/<img>` element. The active slide is eager/high-priority; inactive slides are lazy.
- Next Image's server-side optimizer is disabled (`images.unoptimized`) to avoid CPU-heavy per-request image processing on shared hosting.
- Admin, account, login, and footer logo references use the small checked-in WebP brand asset. Store-configured logo URLs fall back to that asset if the configured URL fails.
- A branded route loading fallback replaces blank-looking transitions while server-rendered routes are pending.
- Browser-side upload compression starts at 512 KiB and uses high-quality WebP settings. The browser prepares images before upload; the shared host stores the prepared file rather than running image conversion for every upload.
- Video upload continues to validate and store MP4 files without running FFmpeg transcoding in the web request. Video playback remains poster-first / metadata-only or near-viewport loaded in the existing components.

## Shared-hosting design

The normal product/category/gallery image upload path should not invoke Sharp or FFmpeg on the shared host. New uploads are prepared in the administrator's browser, then saved to persistent media storage. UUID media URLs already use long-lived immutable cache headers.

`next/image` server optimization is disabled to avoid turning each image view into a CPU task on the hosting account. This means pre-existing original images are not automatically converted just by viewing the page. Future uploads made through the Admin UI are browser-optimized. Existing media requires a separate, backed-up migration if it needs bulk conversion.

## Validation still required before production

This archive is a source import, not a built cPanel release. Dependencies were not available in the execution environment, so a production build and full test suite could not be completed here. The owner/technical operator must run `npm ci`, `npx prisma generate`, `npm run lint`, `npm run build`, and the documented release preflight in a matching Linux/Node 22 environment.

Do not run Prisma migrations against the live database as part of this speed change. The existing production runbook documents a known historical migration-ordering defect and requires a guarded preflight and explicit approval before activation.

## Required mobile QA

Test on a real mobile phone and a throttled Lighthouse profile:

- Home opens without the full-screen intro delay.
- Hero poster appears promptly; video remains poster-first.
- Shop, product detail, collections, cart, login/profile and browser Back work without blank screens.
- Admin sidebar, login and storefront header/footer logos appear.
- Upload a large JPEG/PNG through each Admin upload path; verify the stored asset is WebP where browser conversion is supported and that textile detail remains acceptable.
- Upload an MP4; verify the poster appears before playback and the video plays correctly.
