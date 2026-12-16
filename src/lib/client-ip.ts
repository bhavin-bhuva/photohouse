type HeaderSource =
  | { get(name: string): string | null }
  | Record<string, string | string[] | undefined>;

/**
 * The visitor's IP address, for rate limits and logs.
 *
 * Production is reached only through the Cloudflare tunnel (the app listens on 127.0.0.1), and Cloudflare
 * sets `cf-connecting-ip` itself, replacing any value the visitor sends. `x-forwarded-for` is NOT used when
 * that header is present: its first entry is whatever the visitor wrote, so a brute-forcer could send a new
 * fake address with every guess. The fallbacks are only for local development without Cloudflare.
 */
export function clientIp(h: HeaderSource | null | undefined): string | null {
  if (!h) return null;
  const get = (name: string): string | null => {
    const v = typeof h.get === "function"
      ? (h as { get(name: string): string | null }).get(name)
      : (h as Record<string, string | string[] | undefined>)[name];
    return (Array.isArray(v) ? v[0] : v)?.trim() || null;
  };
  return get("cf-connecting-ip") ?? get("x-forwarded-for")?.split(",")[0].trim() ?? get("x-real-ip");
}
