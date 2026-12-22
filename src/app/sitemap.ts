import type { MetadataRoute } from "next";

// NEXTAUTH_URL is only set when the server runs, not in the build.
export const dynamic = "force-dynamic";

export default function sitemap(): MetadataRoute.Sitemap {
  const site = process.env.NEXTAUTH_URL ?? "http://localhost:3000";
  return ["/", "/pricing"].map((path) => ({ url: new URL(path, site).href }));
}
