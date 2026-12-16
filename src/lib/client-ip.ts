type HeaderSource =
  | { get(name: string): string | null }
  | Record<string, string | string[] | undefined>;

/**
 * The visitor's IP address, for rate limits and logs.
 *
 * Production is reached only through the Cloudflare tunnel (the app listens on 127.0.0.1), and Cloudflare
 * sets `cf-connecting-ip` itself, replacing any value the visitor sends. `x-forwarded-for` is NOT used when
 * that header is present: its first entry is whatever the visitor wrote, so a brute-forcer could send a new
 * fake address with every guess. The fallbacks are only for local development without Cloudflare; in
 * production a request without `cf-connecting-ip` gets null (the lockout then uses one shared "unknown" key).
 */
export function clientIp(h: HeaderSource | null | undefined): string | null {
  if (!h) return null;
  const get = (name: string): string | null => {
    const v = typeof h.get === "function"
      ? (h as { get(name: string): string | null }).get(name)
      : (h as Record<string, string | string[] | undefined>)[name];
    return (Array.isArray(v) ? v[0] : v)?.trim() || null;
  };
  const cf = get("cf-connecting-ip");
  // In production a request without it did not come through Cloudflare: never trust visitor-written headers.
  if (cf || process.env.NODE_ENV === "production") return cf;
  return get("x-forwarded-for")?.split(",")[0].trim() ?? get("x-real-ip");
}

/**
 * Key for per-visitor rate limits. An IPv6 visitor usually owns a whole /64 (2^64 addresses), so IPv6 is
 * keyed on its first four groups; IPv4 on the full address.
 */
export function rateLimitKey(ip: string | null): string {
  if (!ip) return "unknown";
  if (!ip.includes(":")) return ip;
  if (ip.includes(".")) return ip.slice(ip.lastIndexOf(":") + 1); // IPv4-mapped, e.g. ::ffff:1.2.3.4
  const [head, tail = ""] = ip.toLowerCase().split("::");
  const h = head ? head.split(":") : [];
  const t = tail ? tail.split(":") : [];
  const groups = ip.includes("::") ? [...h, ...Array(Math.max(0, 8 - h.length - t.length)).fill("0"), ...t] : h;
  return groups.slice(0, 4).map((g) => g.replace(/^0+(?=.)/, "")).join(":") + "::/64";
}
