"use client";

import { useEffect, useState, memo } from "react";

import { cardLayout, darkBackground, type QrCardStyle } from "@/lib/qr-card-style";

function QRCardPreviewInner({
  galleryUrl,
  eventTitle,
  studioName,
  studioLogoUrl,
  brandColor,
  pin,
  showPin,
  customMessage, orientation, bgColor, bgImageUrl, bgBlur, bgOpacity,
}: Omit<QrCardStyle, "bgS3Key"> & {
  bgImageUrl?: string | null;
  galleryUrl: string;
  eventTitle: string;
  studioName: string;
  studioLogoUrl?: string;
  brandColor: string;
  pin?: string;
  showPin: boolean;
  customMessage: string;
}) {
  const [qrDataUrl, setQrDataUrl] = useState<string | null>(null);

  // Fetch QR from /api/qr route (server-side generation).
  // qrcode package must NOT be imported client-side — its pngjs dependency
  // has a browser bundle that breaks React 19's /_global-error prerender.
  useEffect(() => {
    let cancelled = false;
    setQrDataUrl(null);

    const params = new URLSearchParams({
      url: galleryUrl,
      color: brandColor,
      size: "100",
    });

    fetch(`/api/qr?${params}`)
      .then((res) => (res.ok ? res.text() : Promise.reject()))
      .then((dataUrl) => {
        if (!cancelled) setQrDataUrl(dataUrl);
      })
      .catch(() => null);

    return () => {
      cancelled = true;
    };
  }, [galleryUrl, brandColor]);

  const layout = cardLayout(orientation, studioLogoUrl ? 120 : 0, !!customMessage);
  const { width, height, portrait, qrLeft, qrTop } = layout;
  const scale = 300 / 1004;
  const ink = (color: string) => darkBackground(bgColor ?? undefined) ? "white" : color;
  const align = { x: portrait ? width / 2 : 60, textAnchor: portrait ? "middle" : "start" } as const;

  return (
    <div style={{ position: "relative", overflow: "hidden", borderRadius: 8,
      width: portrait ? 191 : 300, height: portrait ? 300 : 191,
      background: bgColor ?? "#ffffff", boxShadow: "0 4px 20px rgba(0,0,0,0.15)" }}>
      {bgImageUrl && (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={bgImageUrl} alt="" style={{ position: "absolute", inset: 0, width: "100%", height: "100%",
          objectFit: "cover", filter: `blur(${bgBlur * scale}px)`, opacity: bgOpacity / 100 }} />
      )}
      <svg viewBox={`0 0 ${width} ${height}`} width="100%" height="100%" style={{ position: "relative" }}
        fontFamily="Noto Sans, sans-serif">
        {!portrait && <path d="M580 40V598" stroke={brandColor} strokeOpacity=".3" strokeWidth="1.5" />}
        {studioLogoUrl && <image href={studioLogoUrl} x={portrait ? 0 : 60} y={80} width={portrait ? width : 500}
          height={120} preserveAspectRatio={portrait ? "xMidYMid meet" : "xMinYMid meet"} />}
        <text {...align} y={layout.studioY} fontSize={26} fontWeight="bold" fill={ink("#111827")}>{studioName}</text>
        <text {...align} y={layout.titleY} fontSize={38} fontWeight="bold" fontFamily="Noto Serif, serif"
          fill={ink("#1f2937")}>{eventTitle}</text>
        <text {...align} y={layout.messageY} fontSize={18} fill={ink("#6b7280")}>{customMessage}</text>
        {showPin && pin && <>
          <rect x={portrait ? 215 : 60} y={layout.pinY} width={208} height={48} rx={24} fill={brandColor} />
          <text {...align} x={portrait ? 319 : 80} y={layout.pinY + 31} fill="white" fontSize={13}>
            PIN <tspan fontFamily="monospace" fontSize={22} fontWeight="bold">{pin}</tspan>
          </text>
        </>}
        {qrDataUrl && <image href={qrDataUrl} x={qrLeft} y={qrTop} width={320} height={320} />}
        <text {...align} y={height - 88} fontSize={18} fill={ink("#9ca3af")}>Scan to view your photos</text>
        <text x={width / 2} y={height - 20} textAnchor="middle" fontSize={14} fill={ink("#d1d5db")}>photohouse.co.in</text>
        {!portrait && <text x={792} y={height - 20} textAnchor="middle" fontSize={13} fill={ink("#9ca3af")}>Your Gallery</text>}
        <rect y={height - 8} width={width} height={8} fill={brandColor} />
      </svg>
    </div>
  );
}

// memo applied here rather than at the module-level export to avoid
// React API calls during Next.js static prerender initialisation.
export const QRCardPreview = memo(QRCardPreviewInner);
