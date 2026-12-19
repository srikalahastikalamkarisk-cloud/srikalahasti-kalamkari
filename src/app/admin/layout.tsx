import type { Metadata } from "next";
import type { CSSProperties } from "react";
import "./admin-theme.css";
import { prisma } from "@/lib/prisma";
import { resolveStoreTheme, themeCssVariables } from "@/lib/store-themes";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { robots: { index: false, follow: false, noarchive: true } };

export default async function AdminLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  let themeId: string | null = null;

  try {
    const settings = await prisma.storeSettings.findUnique({
      where: { id: "primary" },
      select: { themeId: true },
    });
    themeId = settings?.themeId ?? null;
  } catch {
    // Fall back to the original theme if settings cannot be read.
  }

  const themeVariables = themeCssVariables(resolveStoreTheme(themeId));

  return (
    <div className="sk-admin-theme-root" style={themeVariables as CSSProperties}>
      {children}
    </div>
  );
}
