import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  output: "standalone",
  serverExternalPackages: ["sharp", "qrcode-generator"],
  // The site lives at photohouse.co.in. Old app. links (shared galleries, printed QR codes) keep working.
  async redirects() {
    return ["app.photohouse.co.in", "www.photohouse.co.in"].map((value) => ({
      source: "/:path*",
      has: [{ type: "host" as const, value }],
      destination: "https://photohouse.co.in/:path*",
      permanent: false,
    }));
  },
  // Client galleries (open ones pass through /api/share-grant) and team invites never belong in search results.
  async headers() {
    return ["/share/:path*", "/join/:path*", "/api/:path*"].map((source) => ({
      source,
      headers: [{ key: "X-Robots-Tag", value: "noindex, nofollow" }],
    }));
  },
  experimental: {
    workerThreads: false,
    cpus: 1,
    // Enable Turbopack filesystem cache — may stabilise module initialisation
    // for /_global-error prerender (Next.js 16.1.6 bug, digest 3484053479).
    turbopackFileSystemCacheForBuild: true,
    serverActions: {
      bodySizeLimit: '50mb',
    },
  },
};

export default nextConfig;
