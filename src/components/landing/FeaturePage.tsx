// One public page about one feature: what it does, how it works, questions.
import type { ReactNode } from "react";
import Link from "next/link";
import { Logo } from "@/components/ui/Logo";
import { getServerT } from "@/lib/i18n/server";
import { getSetting, isSignupsEnabled, SETTING_KEYS } from "@/lib/platform-settings";
import { display } from "./font";
import { Footer } from "./Footer";
import s from "./landing.module.css";

export async function FeaturePage({ feature, hero, steps }: { feature: "selfie" | "qr"; hero: ReactNode; steps: ReactNode[] }) {
  const [all, support, signups] = await Promise.all([getServerT(), getSetting(SETTING_KEYS.SUPPORT_EMAIL), isSignupsEnabled()]);
  const t = all.features;
  const page = t[feature];
  const action = (
    <Link href={signups ? "/register" : "/login"} className={s.button}>{signups ? all.landing.start : all.nav.signIn}</Link>
  );

  return (
    <div className={`${s.page} ${display.variable}`} data-theme="dark">
      <a href="#main" className={s.skip}>{all.landing.skip}</a>
      <header className={s.nav}>
        <Link href="/"><Logo /></Link>
        <nav aria-label={all.landing.navLabel}>
          <Link href="/find-event-photos-with-selfie" aria-current={feature === "selfie" ? "page" : undefined}>{t.selfie.link}</Link>
          <Link href="/share-event-photos-qr-code" aria-current={feature === "qr" ? "page" : undefined}>{t.qr.link}</Link>
          <Link href="/pricing">{all.landing.nav.plans}</Link>
          <Link href="/login" className={s.signIn}>{all.nav.signIn}</Link>
        </nav>
      </header>

      <main id="main">
        <section className={`${s.section} ${s.featureHero}`}>
          <div>
            <h1>{page.title}</h1>
            <p>{page.sub}</p>
            {action}
          </div>
          <div>{hero}</div>
        </section>

        <section className={s.section}>
          <div className={s.head}><h2>{t.how}</h2></div>
          <ol className={s.rows}>
            {page.steps.map((step, i) => (
              <li key={step.title}>
                <div><h3>{step.title}</h3><p>{step.body}</p></div>
                <div className={s.visual} aria-hidden="true">{steps[i]}</div>
              </li>
            ))}
          </ol>
        </section>

        <section className={s.section}>
          <div className={s.head}><h2>{t.questions}</h2></div>
          <dl className={s.questions}>
            {page.questions.map(({ q, a }) => (
              <div key={q}><dt>{q}</dt><dd>{a}</dd></div>
            ))}
          </dl>
        </section>

        <section className={`${s.section} ${s.close}`}>
          <h2>{all.landing.close.line1}<br /><span>{all.landing.close.line2}</span></h2>
          {action}
        </section>
      </main>

      <Footer t={all} email={support.trim()} />
    </div>
  );
}
