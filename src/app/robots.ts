import type { MetadataRoute } from "next";
import { SITE_URL } from "@/lib/seo";

export const dynamic = "force-dynamic";

// Galleries and /api are not listed: a crawler has to open them to see their noindex header (next.config.ts).
export default function robots(): MetadataRoute.Robots {
  return {
    rules: { userAgent: "*", disallow: ["/admin", "/dashboard"] },
    sitemap: new URL("/sitemap.xml", SITE_URL).href,
  };
}
