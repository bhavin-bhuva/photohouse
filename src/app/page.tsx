/* eslint-disable @next/next/no-img-element */
// Public home page. Signed-in visitors never see it: proxy.ts sends them to their dashboard.
import type { Metadata, Viewport } from "next";
import { Gabarito } from "next/font/google";
import Link from "next/link";
import { Check, Lock, Search, X } from "lucide-react";
import { GalleryDemo } from "@/components/landing/GalleryDemo";
import { Lettering } from "@/components/landing/Lettering";
import s from "@/components/landing/landing.module.css";
import { Logo } from "@/components/ui/Logo";
import { billingSettings } from "@/lib/billing";
import { getServerT } from "@/lib/i18n/server";
import { getEventLimits, getPlanStorageLimits, getSetting, isSignupsEnabled, SETTING_KEYS } from "@/lib/platform-settings";
import { generateQRCodeDataURL } from "@/lib/qrGenerator";
import { formatStorageSize } from "@/lib/storage";

const display = Gabarito({ subsets: ["latin"], weight: "800", variable: "--font-display" });

const SITE = process.env.NEXTAUTH_URL ?? "http://localhost:3000";

export const viewport: Viewport = { themeColor: "#0A0A0A" };

export async function generateMetadata(): Promise<Metadata> {
  const { title, description } = (await getServerT()).landing.meta;
  return {
    metadataBase: new URL(SITE),
    title,
    description,
    openGraph: { title, description, url: "/", siteName: "PhotoHouse", images: ["/landing/share.jpg"] },
    twitter: { card: "summary_large_image" },
  };
}

// Attribution the photo licences ask for (Wikimedia Commons).
const COMMONS = "https://commons.wikimedia.org/wiki/File:";
const BY_SA = ["CC BY-SA 4.0", "https://creativecommons.org/licenses/by-sa/4.0/"];
const BY_2 = ["CC BY 2.0", "https://creativecommons.org/licenses/by/2.0/"];
const CREDITS = [
  ["Praveen", "A_wedding_Hindu_culture_religion_rites_rituals_sights.jpg", BY_2],
  ["Symphoney Symphoney", "(A)_Hindu_wedding,_Saptapadi_ritual_before_Agni_Yajna.jpg", BY_2],
  ["Syed Haad", "A_traditional_bride.jpg", BY_SA],
  ["Yugaljoshi", "Ear_ring_for_Indian_Wedding_3.jpg", BY_SA],
  ["Yugaljoshi", "Hand_Art_for_Indian_Wedding.jpg", BY_SA],
  ["Wikilover90", "A_bride_and_groom_greeting_for_the_first_time_in_wedding_ceremony.jpg", BY_SA],
  ["Wikilover90", "A_bride_and_groom_greeting_in_wedding_ceremony.jpg", BY_SA],
  ["Wikilover90", "Indian_wedding_139.jpg", BY_SA],
  ["Wikilover90", "Indian_wedding_148.jpg", BY_SA],
  ["Kashish1711", "Engagement_ceremony.jpg", BY_SA],
  ["Kashish1711", "Chuda_and_kalire_ceremony.jpg", BY_SA],
  ["Gkm563", "Marigold_flower_garlands_decorating_night_festival_stall,_India.jpg", ["CC0", "https://creativecommons.org/publicdomain/zero/1.0/"]],
] as const;

function Thumb({ name, className }: { name: string; className?: string }) {
  return <img src={`/landing/${name}.webp`} alt="" width={96} height={96} loading="lazy" className={className} />;
}

export default async function HomePage() {
  const [all, storage, events, billing, support, signups, qr] = await Promise.all([
    getServerT(),
    getPlanStorageLimits(),
    getEventLimits(),
    billingSettings(),
    getSetting(SETTING_KEYS.SUPPORT_EMAIL),
    isSignupsEnabled(),
    generateQRCodeDataURL(SITE, { size: 240 }),
  ]);
  const t = all.landing;
  const free = formatStorageSize(storage.FREE);
  const freeEvents = events.FREE ? all.pricing.features.events(String(events.FREE)) : all.pricing.unlimited;
  const email = support.trim();

  // With signups switched off the register form refuses everyone: offer sign-in instead.
  const action = (
    <Link href={signups ? "/register" : "/login"} className={s.button}>{signups ? t.start : all.nav.signIn}</Link>
  );

  const visuals = {
    find: (
      <div className={s.finder}>
        <Search size={20} strokeWidth={1.5} />
        {["sofa", "ring", "puja", "hands", "rings"].map((n) => <Thumb key={n} name={n} className={["sofa", "puja"].includes(n) ? s.dim : s.match} />)}
      </div>
    ),
    pick: (
      <div className={s.note}>
        <Thumb name="earring" />
        <span className={s.badge}><Check size={16} strokeWidth={2.5} /></span>
        <p>{t.client.note}</p>
      </div>
    ),
    open: (
      <div className={s.pin}>
        <Lock size={20} strokeWidth={1.5} />
        {["4", "0", "7", ""].map((d, i) => <span key={i}>{d}</span>)}
      </div>
    ),
    // A real code: it opens this site.
    scan: <img src={qr} alt="" width={120} height={120} loading="lazy" className={s.qr} />,
  };

  const burst = [
    { cls: s.soft, keep: false },
    { cls: s.left, keep: false },
    { cls: "", keep: true },
    { cls: s.right, keep: false },
  ];

  return (
    <div className={`${s.page} ${display.variable}`} data-theme="dark">
      <a href="#main" className={s.skip}>{t.skip}</a>

      <div className={s.first}>
        <header className={s.nav}>
          <Link href="/"><Logo /></Link>
          <nav aria-label={t.navLabel}>
            <a href="#gallery">{t.nav.gallery}</a>
            <a href="#clients">{t.nav.clients}</a>
            <a href="#plans">{t.nav.plans}</a>
            <Link href="/login" className={s.signIn}>{all.nav.signIn}</Link>
          </nav>
        </header>

        <section className={s.hero}>
          <h1><span className={s.srOnly}>{t.hero.title}</span><Lettering /></h1>
          <div className={s.heroFoot}>
            <p>{t.hero.sub(free)}</p>
            {action}
          </div>
        </section>

        <div className={s.ticker}>
          <input type="checkbox" id="ticker-pause" className={s.srOnly} />
          <div className={s.track} aria-hidden="true">
            {[0, 1].map((half) => (
              <div key={half}>
                {[...t.ticker, ...t.ticker].map((word, i) => (
                  <span key={i}>{word}<Check size={18} strokeWidth={3} /></span>
                ))}
              </div>
            ))}
          </div>
          <label htmlFor="ticker-pause">
            <span className={s.srOnly}>{t.pause}</span>
            <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true" fill="currentColor">
              <path className={s.pauseIcon} d="M4 3h3v10H4zM9 3h3v10H9z" />
              <path className={s.playIcon} d="M5 3l8 5-8 5z" />
            </svg>
          </label>
        </div>
      </div>

      <main id="main">
        <section id="gallery" className={s.section}>
          <div className={s.head}>
            <h2>{t.gallery.title}</h2>
            <p>{t.gallery.sub}</p>
          </div>
          <GalleryDemo />
        </section>

        <section id="clients" className={s.section}>
          <div className={s.head}><h2>{t.client.title}</h2></div>
          <ul className={s.rows}>
            {(["find", "pick", "open", "scan"] as const).map((key) => (
              <li key={key}>
                <div>
                  <h3>{t.client.rows[key].title}</h3>
                  <p>{t.client.rows[key].body}</p>
                </div>
                <div className={s.visual} aria-hidden="true">{visuals[key]}</div>
              </li>
            ))}
          </ul>
        </section>

        <section className={s.section}>
          <div className={s.head}>
            <h2>{t.studio.title}</h2>
            <p>{t.studio.sub}</p>
          </div>
          <ol className={s.burst}>
            {burst.map((frame, i) => (
              <li key={i} className={frame.keep ? s.kept : undefined}>
                <div><img src="/landing/ring.webp" alt="" width={900} height={600} loading="lazy" className={frame.cls} /></div>
                <p>
                  {frame.keep ? <Check size={18} strokeWidth={2} aria-hidden="true" /> : <X size={18} strokeWidth={2} aria-hidden="true" />}
                  {t.studio.frames[i]}
                </p>
              </li>
            ))}
          </ol>
          <ul className={s.facts}>
            {t.studio.facts.map((f) => (
              <li key={f.title}><h3>{f.title}</h3><p>{f.body}</p></li>
            ))}
          </ul>
        </section>

        <section id="plans" className={s.section}>
          <div className={s.head}>
            <h2>{t.plans.title}</h2>
            <p><Link href="/pricing" className={s.link}>{t.plans.compare}</Link></p>
          </div>
          <ul className={s.plans}>
            <li>
              <h3>{all.pricing.plans.free.name}</h3>
              <p className={s.figure}>{free}</p>
              <p>{t.plans.free(freeEvents)}</p>
            </li>
            <li>
              <h3>{all.pricing.plans.payg.name}</h3>
              <p className={s.figure}>
                {billing.pricePerGbMinor ? t.plans.price((billing.pricePerGbMinor / 100).toFixed(2)) : t.plans.culling}
              </p>
              <p>{t.plans.payg(free)}</p>
            </li>
          </ul>
        </section>

        <section className={`${s.section} ${s.close}`}>
          <h2>{t.close.line1}<br /><span>{t.close.line2}</span></h2>
          {action}
        </section>
      </main>

      <footer className={s.footer}>
        <div>
          <p>© {new Date().getFullYear()} PhotoHouse</p>
          <nav aria-label={t.footerLabel}>
            <Link href="/pricing">{t.nav.plans}</Link>
            <Link href="/login">{all.nav.signIn}</Link>
            {email && <a href={`mailto:${email}`}>{email}</a>}
          </nav>
        </div>
        <details>
          <summary>{t.credits}</summary>
          <ul>
            {CREDITS.map(([by, file, [licence, url]]) => (
              <li key={file}>
                <a href={COMMONS + encodeURIComponent(file)}>{file.replace(/\.jpg$/, "").replaceAll("_", " ")}</a>, {by},{" "}
                <a href={url}>{licence}</a>
              </li>
            ))}
          </ul>
          <p>{t.creditsNote}</p>
        </details>
      </footer>
    </div>
  );
}
