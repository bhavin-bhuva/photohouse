import type { MetadataRoute } from "next";

export const dynamic = "force-dynamic";

// Galleries and /api are not listed: a crawler has to open them to see their noindex header (next.config.ts).
export default function robots(): MetadataRoute.Robots {
  const site = process.env.NEXTAUTH_URL ?? "http://localhost:3000";
  return {
    rules: { userAgent: "*", disallow: ["/admin", "/dashboard"] },
    sitemap: new URL("/sitemap.xml", site).href,
  };
}
