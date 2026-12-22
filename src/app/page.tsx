/* eslint-disable @next/next/no-img-element */
// Public home page. Signed-in visitors never see it: proxy.ts sends them to their dashboard.
import type { Viewport } from "next";
import Link from "next/link";
import { Check, Lock, Search, X } from "lucide-react";
import { display } from "@/components/landing/font";
import { Footer } from "@/components/landing/Footer";
import { GalleryDemo } from "@/components/landing/GalleryDemo";
import { Lettering } from "@/components/landing/Lettering";
import s from "@/components/landing/landing.module.css";
import { Logo } from "@/components/ui/Logo";
import { billingSettings } from "@/lib/billing";
import { getServerT } from "@/lib/i18n/server";
import { getEventLimits, getPlanStorageLimits, getSetting, isSignupsEnabled, SETTING_KEYS } from "@/lib/platform-settings";
import { generateQRCodeDataURL } from "@/lib/qrGenerator";
import { pageMetadata, SITE_URL } from "@/lib/seo";
import { formatStorageSize } from "@/lib/storage";

export const viewport: Viewport = { themeColor: "#0A0A0A" };

export async function generateMetadata() {
  const { title, description } = (await getServerT()).landing.meta;
  return pageMetadata("/", title, description);
}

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
    generateQRCodeDataURL(SITE_URL, { size: 240 }),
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
        {/* 2 and 4 are the same person at the same event */}
        {[1, 2, 3, 4, 5].map((n) => <Thumb key={n} name={`face-${n}`} className={n % 2 ? s.dim : s.match} />)}
      </div>
    ),
    pick: (
      <div className={s.note}>
        <Thumb name="club" />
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

  // Rows with a page of their own.
  const more = { find: "/find-event-photos-with-selfie", scan: "/share-event-photos-qr-code" };

  // What search engines should know: the site's name, and that PhotoHouse is software with a free plan.
  const facts = {
    "@context": "https://schema.org",
    "@graph": [
      { "@type": "WebSite", name: "PhotoHouse", url: SITE_URL },
      { "@type": "Organization", name: "PhotoHouse", url: SITE_URL, logo: new URL("/apple-icon.png", SITE_URL).href },
      {
        "@type": "SoftwareApplication",
        name: "PhotoHouse",
        url: SITE_URL,
        description: t.meta.description,
        applicationCategory: "MultimediaApplication",
        operatingSystem: "Web",
        offers: { "@type": "Offer", price: "0", priceCurrency: "INR" },
      },
    ],
  };

  const burst = [
    { cls: s.soft, keep: false },
    { cls: s.left, keep: false },
    { cls: "", keep: true },
    { cls: s.right, keep: false },
  ];

  return (
    <div className={`${s.page} ${display.variable}`} data-theme="dark">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(facts).replace(/</g, "\\u003c") }} />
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
                  <h3>{key in more ? <Link href={more[key as keyof typeof more]}>{t.client.rows[key].title}</Link> : t.client.rows[key].title}</h3>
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
                <div><img src="/landing/runner.webp" alt="" width={900} height={600} loading="lazy" className={frame.cls} /></div>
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

      <Footer t={all} email={email} />
    </div>
  );
}
