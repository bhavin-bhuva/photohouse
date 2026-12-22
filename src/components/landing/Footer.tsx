import Link from "next/link";
import type { Translations } from "@/lib/i18n/locales/en";
import s from "./landing.module.css";

// Every photo is CC0 (public domain). The credits are a courtesy.
const COMMONS = "https://commons.wikimedia.org/wiki/File:";
const CC0 = "https://creativecommons.org/publicdomain/zero/1.0/";
const CREDITS = [
  ["Ezra Jeffrey", "Cheering_concertgoers_(Unsplash).jpg"],
  ["Matty Adame", "Dance_club_(Unsplash).jpg"],
  ["Keith Johnston", "Sherman,_United_States_(Unsplash).jpg"],
  ["Keith Johnston", "Returning_a_kick_(Unsplash).jpg"],
  ["Brooke Cagle", "Groom_follows_behind_bride_(Unsplash).jpg"],
  ["Brooke Cagle", "Bride_leans_into_husband_(Unsplash).jpg"],
  ["Adam Whitlock", "Adam_Whitlock_2017-05-28_(Unsplash).jpg"],
  ["Sergei Solovev", "Happy_Birthday!_(Unsplash).jpg"],
  ["Autumn Goodman", "Mother_Nature,_Summer_(Unsplash).jpg"],
  ["Allef Vinicius", "Smiling_woman_(Unsplash).jpg"],
  ["Michael Dam", "Happy_daughter_(Unsplash).jpg"],
  ["Aziz Acharki", "Happy_(Unsplash).jpg"],
  ["rawpixel.com", "Smiling_businessman_on_a_phone_(Unsplash).jpg"],
  ["rawpixel.com", "Smiling_woman_with_a_phone_(Unsplash).jpg"],
] as const;

export function Footer({ t, email }: { t: Translations; email: string }) {
  return (
    <footer className={s.footer}>
      <div>
        <p>© {new Date().getFullYear()} PhotoHouse</p>
        <nav aria-label={t.landing.footerLabel}>
          <Link href="/find-event-photos-with-selfie">{t.features.selfie.link}</Link>
          <Link href="/share-event-photos-qr-code">{t.features.qr.link}</Link>
          <Link href="/pricing">{t.landing.nav.plans}</Link>
          <Link href="/login">{t.nav.signIn}</Link>
          {email && <a href={`mailto:${email}`}>{email}</a>}
        </nav>
      </div>
      <details>
        <summary>{t.landing.credits}</summary>
        <ul>
          {CREDITS.map(([by, file]) => (
            <li key={file}>
              <a href={COMMONS + encodeURIComponent(file)}>{file.replace(/\.jpg$/, "").replaceAll("_", " ")}</a>, {by},{" "}
              <a href={CC0}>CC0</a>
            </li>
          ))}
        </ul>
        <p>{t.landing.creditsNote}</p>
      </details>
    </footer>
  );
}
