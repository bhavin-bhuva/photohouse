/* eslint-disable @next/next/no-img-element */
import type { Viewport } from "next";
import { Search } from "lucide-react";
import { FeaturePage } from "@/components/landing/FeaturePage";
import s from "@/components/landing/landing.module.css";
import { getServerT } from "@/lib/i18n/server";
import { pageMetadata } from "@/lib/seo";

export const viewport: Viewport = { themeColor: "#0A0A0A" };

export async function generateMetadata() {
  const { title, description } = (await getServerT()).features.selfie.meta;
  return pageMetadata("/find-event-photos-with-selfie", title, description);
}

// The bride is in face-2 and face-4, and in "couple" and "embrace".
function Faces({ names, found }: { names: number[]; found?: boolean }) {
  return names.map((n) => (
    <img key={n} src={`/landing/face-${n}.webp`} alt="" width={96} height={96} loading="lazy" className={found ? (n % 2 ? s.dim : s.match) : undefined} />
  ));
}

export default async function SelfiePage() {
  const t = (await getServerT()).features.selfie;
  return (
    <FeaturePage
      feature="selfie"
      hero={
        <div className={s.found} role="img" aria-label={t.heroAlt}>
          {["club", "couple", "candles", "colour", "embrace", "rally"].map((n) => (
            <img key={n} src={`/landing/${n}.webp`} alt="" width={900} height={600} className={["couple", "embrace"].includes(n) ? s.match : s.dim} />
          ))}
        </div>
      }
      steps={[
        <div key="detect" className={s.finder}><Faces names={[1, 2, 3, 4, 5]} /></div>,
        <div key="selfie" className={s.selfie}><Faces names={[2]} /></div>,
        <div key="found" className={s.finder}><Search size={20} strokeWidth={1.5} /><Faces names={[1, 2, 3, 4, 5]} found /></div>,
      ]}
    />
  );
}
