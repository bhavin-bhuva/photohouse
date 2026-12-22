export interface QrCardStyle {
  orientation: "landscape" | "portrait";
  bgColor: string | null;
  bgBlur: number;
  bgOpacity: number;
  bgS3Key?: string | null;
}

function clamp(value: number, min: number, max: number, fallback: number) {
  return Number.isFinite(value) ? Math.max(min, Math.min(max, Math.round(value))) : fallback;
}

export function parseQrCardStyle(input: QrCardStyle, { ownerId, eventId }: { ownerId: string; eventId: string }): QrCardStyle {
  const prefix = `photographers/${ownerId}/events/${eventId}/qr-bg/`;
  const key = input.bgS3Key;
  return {
    orientation: input.orientation === "portrait" ? "portrait" : "landscape",
    bgColor: typeof input.bgColor === "string" && /^#[0-9a-f]{6}$/i.test(input.bgColor) ? input.bgColor : null,
    bgBlur: clamp(input.bgBlur, 0, 20, 0),
    bgOpacity: clamp(input.bgOpacity, 10, 100, 100),
    bgS3Key: typeof key === "string" && key.startsWith(prefix) && !key.includes("..") ? key : null,
  };
}

export function darkBackground(color = "#ffffff") {
  const rgb = parseInt(color.slice(1), 16);
  return (rgb >> 16) * 0.299 + ((rgb >> 8) & 255) * 0.587 + (rgb & 255) * 0.114 < 140;
}

export function cardLayout(orientation: QrCardStyle["orientation"], logoHeight = 0, message = false) {
  const portrait = orientation === "portrait";
  const width = portrait ? 638 : 1004;
  const height = portrait ? 1004 : 638;
  const studioY = logoHeight ? 80 + logoHeight + 24 + 32 : 96;
  return {
    portrait, width, height, studioY,
    titleY: studioY + 56,
    messageY: studioY + 108,
    pinY: studioY + 108 + (message ? 48 : 8),
    qrTop: portrait ? height - 470 : 159,
    qrLeft: portrait ? (width - 320) / 2 : 624,
  };
}
