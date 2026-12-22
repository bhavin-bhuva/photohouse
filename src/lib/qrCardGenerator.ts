import { cardLayout, darkBackground } from "./qr-card-style";
import sharp from "sharp";
import { GetObjectCommand } from "@aws-sdk/client-s3";
import type { Readable } from "stream";
import { generateQRCode } from "./qrGenerator";
import { createS3Client } from "@/lib/storage-client";

const s3 = createS3Client();

// Business card at 300dpi: 85mm × 54mm


export interface QRCardParams {
  orientation: "landscape" | "portrait";
  bgColor?: string;
  bgImage?: Buffer;
  bgBlur: number;
  bgOpacity: number;
  galleryUrl: string;
  eventTitle: string;
  studioName: string;
  studioLogoS3Key?: string;
  pin?: string;
  showPin: boolean;
  customMessage?: string;
  brandColor: string; // hex e.g. #FF5733
}

async function streamToBuffer(stream: Readable): Promise<Buffer> {
  const chunks: Buffer[] = [];
  for await (const chunk of stream) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  }
  return Buffer.concat(chunks);
}

function escapeXml(str: string): string {
  return str
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function hexToRgb(hex: string): { r: number; g: number; b: number } {
  const clean = hex.replace("#", "");
  const full =
    clean.length === 3
      ? clean
          .split("")
          .map((c) => c + c)
          .join("")
      : clean;
  return {
    r: parseInt(full.slice(0, 2), 16),
    g: parseInt(full.slice(2, 4), 16),
    b: parseInt(full.slice(4, 6), 16),
  };
}

function buildCardSvg(params: QRCardParams, logoRenderedHeight: number): Buffer {
  const { studioName, eventTitle, customMessage, pin, showPin, brandColor } =
    params;
  const x = (s: string) => escapeXml(s);
  const { r, g, b } = hexToRgb(brandColor);

  // Vertical text positions — shift down when logo is present
  const { portrait, width: CARD_W, height: CARD_H, studioY: studioNameY,
    titleY: eventTitleY, messageY: customMsgY, pinY } =
    cardLayout(params.orientation, logoRenderedHeight, !!customMessage);
  const align = portrait ? 'x="319" text-anchor="middle"' : 'x="60"';
  const ink = (color: string) => darkBackground(params.bgColor) ? "white" : color;
  const scanY = Math.max(pinY + (showPin && pin ? 72 : 16), CARD_H - 88);

  const msgEl = customMessage
    ? `<text
        ${align} y="${customMsgY}"
        font-family="'Noto Sans', Arial, Helvetica, sans-serif"
        font-size="18" fill="${ink("#6b7280")}"
      >${x(customMessage)}</text>`
    : "";

  const pinEl =
    showPin && pin
      ? `<rect x="${portrait ? 215 : 60}" y="${pinY}" width="208" height="48" rx="24" fill="${brandColor}"/>
         <text text-anchor="${portrait ? 'middle' : 'start'}" y="${pinY + 31}" font-family="'Noto Sans', Arial, Helvetica, sans-serif" font-size="18" fill="white">
           <tspan x="${portrait ? 319 : 80}" font-size="13" fill-opacity="0.8">PIN</tspan><tspan dx="6" font-family="'Noto Sans Mono', monospace" font-size="22" font-weight="700">${x(pin)}</tspan>
         </text>`
      : "";

  return Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${CARD_W}" height="${CARD_H}">
  <!-- Divider -->
  ${portrait ? "" : `<line x1="580" y1="40" x2="580" y2="${CARD_H - 40}"
    stroke="rgba(${r},${g},${b},0.3)" stroke-width="1.5"/>`}

  <!-- Studio name -->
  <text
    ${align} y="${studioNameY}"
    font-family="'Noto Sans', Arial, Helvetica, sans-serif"
    font-size="26" font-weight="700" fill="${ink("#111827")}"
  >${x(studioName)}</text>

  <!-- Event title -->
  <text
    ${align} y="${eventTitleY}"
    font-family="'Noto Serif', Georgia, 'Times New Roman', serif"
    font-size="38" font-weight="700" fill="${ink("#1f2937")}"
  >${x(eventTitle)}</text>

  ${msgEl}
  ${pinEl}

  <!-- Scan instruction -->
  <text
    ${align} y="${scanY}"
    font-family="'Noto Sans', Arial, Helvetica, sans-serif"
    font-size="18" fill="${ink("#9ca3af")}"
  >Scan to view your photos</text>

  <!-- Footer branding — centred across full card -->
  <text
    x="${CARD_W / 2}" y="${CARD_H - 20}"
    font-family="'Noto Sans', Arial, Helvetica, sans-serif"
    font-size="14" fill="${ink("#d1d5db")}" text-anchor="middle"
  >photohouse.co.in</text>

  ${portrait ? "" : `<text
    x="${580 + (CARD_W - 580) / 2}" y="${CARD_H - 20}"
    font-family="'Noto Sans', Arial, Helvetica, sans-serif"
    font-size="13" fill="${ink("#9ca3af")}" text-anchor="middle"
  >Your Gallery</text>`}
</svg>`);
}

export async function generateQRCard(params: QRCardParams): Promise<Buffer> {
  const { galleryUrl, studioLogoS3Key, brandColor } = params;

  // White base canvas
  const { width: CARD_W, height: CARD_H, portrait, qrTop, qrLeft } = cardLayout(params.orientation);
  const base = sharp({
    create: {
      width: CARD_W,
      height: CARD_H,
      channels: 4,
      background: params.bgColor ?? "#ffffff",
    },
  });

  // QR code using brand color for modules
  const qrBuffer = await generateQRCode(galleryUrl, {
    size: 320,
    color: brandColor,
    margin: 1,
  });

  // Brand color bottom strip (8px, full width) via SVG rect
  const stripSvg = Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${CARD_W}" height="${CARD_H}">
      <rect x="0" y="${CARD_H - 8}" width="${CARD_W}" height="8" fill="${brandColor}"/>
    </svg>`
  );

  const composites: sharp.OverlayOptions[] = [];
  if (params.bgImage) {
    try {
      const image = sharp(params.bgImage).rotate().resize(CARD_W, CARD_H, { fit: "cover" });
      if (params.bgBlur > 0) image.blur(params.bgBlur);
      // Decode to RGBA before scaling opacity so RGB and grayscale inputs have an alpha channel.
      const { data, info } = await image
        .toColourspace("srgb")
        .ensureAlpha()
        .raw()
        .toBuffer({ resolveWithObject: true });
      const alphaScale = params.bgOpacity / 100;
      for (let i = 3; i < data.length; i += 4) {
        data[i] = Math.round(data[i] * alphaScale);
      }
      const input = await sharp(data, { raw: info }).png().toBuffer();
      composites.push({ input, top: 0, left: 0 });
    } catch {
      // Keep the colour fill if the uploaded file cannot be decoded.
    }
  }
  let logoRenderedHeight = 0;

  // Logo from S3 — resize to max 120px tall, maintain aspect ratio
  if (studioLogoS3Key) {
    try {
      const { Body } = await s3.send(
        new GetObjectCommand({
          Bucket: process.env.S3_BUCKET!,
          Key: studioLogoS3Key,
        })
      );
      const raw = await streamToBuffer(Body as Readable);
      const resized = await sharp(raw)
        .resize(portrait ? CARD_W : undefined, 120, { fit: "inside" })
        .png()
        .toBuffer({ resolveWithObject: true });

      logoRenderedHeight = resized.info.height;
      composites.push({ input: resized.data, top: 80, left: portrait ? Math.floor((CARD_W - resized.info.width) / 2) : 60 });
    } catch {
      // S3 fetch failed — continue without logo
    }
  }

  // SVG text overlay (built after logo so Y positions are correct)
  const svgOverlay = buildCardSvg(params, logoRenderedHeight);

  // QR: centred in right panel (x:580–1004, y centred)
  composites.push(
    { input: stripSvg, top: 0, left: 0 },
    { input: svgOverlay, top: 0, left: 0 },
    { input: qrBuffer, top: qrTop, left: qrLeft }
  );

  return base.composite(composites).png({ compressionLevel: 6 }).toBuffer();
}

// A4 at 300dpi: 2480×3508px — fits 6 cards (2 cols × 3 rows) with 8px gaps
export async function generateA4Sheet(cards: QRCardParams[]): Promise<Buffer> {
  const { portrait, width: CARD_W, height: CARD_H } = cardLayout(cards[0]?.orientation);
  const COLS = portrait ? 3 : 2;
  const ROWS = 3;
  const GAP = 8;
  const A4_W = 2480;
  const A4_H = 3508;

  const totalW = COLS * CARD_W + (COLS - 1) * GAP;
  const totalH = ROWS * CARD_H + (ROWS - 1) * GAP;
  const marginX = Math.round((A4_W - totalW) / 2);
  const marginY = Math.round((A4_H - totalH) / 2);

  const sheet = sharp({
    create: {
      width: A4_W,
      height: A4_H,
      channels: 4,
      background: { r: 255, g: 255, b: 255, alpha: 1 },
    },
  });

  const slots = Math.min(cards.length, COLS * ROWS);

  // A sheet of identical copies only needs one decode and render.
  const repeated = slots && cards.every(card => card === cards[0]) ? await generateQRCard(cards[0]) : null;
  const composites = await Promise.all(
    Array.from({ length: slots }, async (_, i): Promise<sharp.OverlayOptions> => {
      const col = i % COLS;
      const row = Math.floor(i / COLS);
      const cardBuf = repeated ?? await generateQRCard(cards[i]);
      return {
        input: cardBuf,
        top: marginY + row * (CARD_H + GAP),
        left: marginX + col * (CARD_W + GAP),
      };
    })
  );

  return sheet.composite(composites).png({ compressionLevel: 6 }).toBuffer();
}
