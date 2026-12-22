import type { Metadata } from "next";

export const SITE_URL = process.env.NEXTAUTH_URL ?? "http://localhost:3000";

/** Pages search engines may list: the sitemap reads this. */
export const PUBLIC_PATHS = ["/", "/pricing", "/find-event-photos-with-selfie", "/share-event-photos-qr-code"] as const;

/** Title, description, canonical address and link preview of a public page. */
export function pageMetadata(path: string, title: string, description: string): Metadata {
  return {
    metadataBase: new URL(SITE_URL),
    title,
    description,
    alternates: { canonical: path },
    openGraph: { title, description, url: path, siteName: "PhotoHouse", images: ["/landing/share.jpg"] },
    twitter: { card: "summary_large_image" },
  };
}
