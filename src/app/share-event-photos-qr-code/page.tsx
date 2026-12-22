/* eslint-disable @next/next/no-img-element */
import type { Viewport } from "next";
import { Lock } from "lucide-react";
import { FeaturePage } from "@/components/landing/FeaturePage";
import s from "@/components/landing/landing.module.css";
import { getServerT } from "@/lib/i18n/server";
import { generateQRCodeDataURL } from "@/lib/qrGenerator";
import { pageMetadata, SITE_URL } from "@/lib/seo";

export const viewport: Viewport = { themeColor: "#0A0A0A" };

export async function generateMetadata() {
  const { title, description } = (await getServerT()).features.qr.meta;
  return pageMetadata("/share-event-photos-qr-code", title, description);
}

export default async function QrPage() {
  const [t, qr] = await Promise.all([getServerT(), generateQRCodeDataURL(SITE_URL, { size: 240 })]);
  return (
    <FeaturePage
      feature="qr"
      // qr-card and qr-sheet are real output of lib/qrCardGenerator.ts.
      hero={<img src="/landing/qr-card.webp" alt={t.features.qr.heroAlt} width={1004} height={638} className={s.card} />}
      steps={[
        <div key="lock" className={s.pin}><Lock size={20} strokeWidth={1.5} />{["4", "0", "7", "1"].map((d) => <span key={d}>{d}</span>)}</div>,
        <img key="sheet" src="/landing/qr-sheet.webp" alt="" width={480} height={679} loading="lazy" className={s.sheet} />,
        <img key="scan" src={qr} alt="" width={120} height={120} loading="lazy" className={s.qr} />,
      ]}
    />
  );
}
