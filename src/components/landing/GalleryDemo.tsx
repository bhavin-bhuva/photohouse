"use client";
/* eslint-disable @next/next/no-img-element */
// The client gallery as a working miniature: real theme tokens, photos can be picked.
import { useState } from "react";
import { Check, Download } from "lucide-react";
import { PREDEFINED_THEMES, themeToCssVars } from "@/lib/gallery-theme";
import { useT } from "@/lib/i18n";
import s from "./landing.module.css";

// The ready-made themes a photographer can choose in event settings (GALLERY_THEMES in lib/plans.ts).
const THEMES = ["minimal", "dark", "cinematic", "warm"] as const;
type Theme = (typeof THEMES)[number];

const COLUMNS = [
  [["bride", 900, 1200], ["hands", 900, 600]],
  [["rings", 900, 600], ["chuda", 900, 1200]],
  [["earring", 900, 1200], ["sofa", 900, 601]],
  [["fire", 900, 675], ["palms", 900, 1200]],
] as const;
type Photo = (typeof COLUMNS)[number][number][0];

export function GalleryDemo() {
  const t = useT().landing.gallery;
  const [theme, setTheme] = useState<Theme>("cinematic");
  const [picked, setPicked] = useState<Photo[]>(["rings", "earring"]);
  const toggle = (p: Photo) => setPicked((now) => (now.includes(p) ? now.filter((x) => x !== p) : [...now, p]));

  return (
    <>
      <fieldset className={s.themes}>
        <legend className={s.srOnly}>{t.themeLabel}</legend>
        {THEMES.map((key) => (
          <label key={key} className={s.theme}>
            <input type="radio" name="gallery-theme" value={key} checked={theme === key} onChange={() => setTheme(key)} />
            <span
              className={s.swatch}
              style={{ background: `linear-gradient(135deg, ${PREDEFINED_THEMES[key].bg} 50%, ${PREDEFINED_THEMES[key].accent} 50%)` }}
            />
            {t.themes[key]}
          </label>
        ))}
      </fieldset>

      <div className={s.demo} style={themeToCssVars(PREDEFINED_THEMES[theme])}>
        <div className={s.cover}>
          <img src="/landing/garlands.webp" alt={t.photos.garlands} width={1920} height={1002} loading="lazy" />
          <div>
            <p>{t.studio}</p>
            <p className={s.coverTitle}>{t.couple}</p>
            <p className={s.meta}>{t.meta}</p>
          </div>
        </div>

        <div className={s.demoBar}>
          <p>{t.hint}</p>
          <span className={s.zip}><Download size={16} strokeWidth={1.5} aria-hidden="true" />{t.downloadAll}</span>
        </div>

        <div className={s.masonry}>
          {COLUMNS.map((column) => (
            <div key={column[0][0]}>
              {column.map(([name, width, height]) => (
                <button key={name} type="button" className={s.photo} aria-pressed={picked.includes(name)} onClick={() => toggle(name)}>
                  <img src={`/landing/${name}.webp`} alt={t.photos[name]} width={width} height={height} loading="lazy" />
                  <span className={s.pick} aria-hidden="true"><Check size={16} strokeWidth={2.5} /></span>
                </button>
              ))}
            </div>
          ))}
        </div>

        <p className={s.selection} aria-live="polite">{t.selected(picked.length)}</p>
      </div>
    </>
  );
}
