/**
 * Derived object keys for an uploaded photo. Pure functions (no SDK, no sharp),
 * safe to import from anywhere on the server.
 */
function splitKey(s3Key: string) {
  const parts = s3Key.split("/");
  const filename = parts[parts.length - 1];
  return { dir: parts.slice(0, -1).join("/"), baseName: filename.replace(/\.[^.]+$/, "") };
}

/**
 * 800 px JPEG thumbnail.
 * "photographers/u1/events/e1/1234-photo.jpg" → "photographers/u1/events/e1/thumbs/1234-photo-thumb.jpg"
 */
export function thumbKeyFor(s3Key: string): string {
  const { dir, baseName } = splitKey(s3Key);
  return `${dir}/thumbs/${baseName}-thumb.jpg`;
}

/**
 * 1920 px JPEG preview (lightbox, hero), used when no CloudFront image transform exists.
 * "photographers/u1/events/e1/1234-photo.jpg" → "photographers/u1/events/e1/previews/1234-photo-1920.jpg"
 */
export function previewKeyFor(s3Key: string): string {
  const { dir, baseName } = splitKey(s3Key);
  return `${dir}/previews/${baseName}-1920.jpg`;
}
