// "photo galleries": every letter of "photo" is something the product handles. A print, a strip of
// negatives, a lens, a QR card, a picked photo. Drawn on one 1260 × 610 board, baseline at y = 330.
import s from "./landing.module.css";

const M = 12; // QR module
const FINDER = ["1111111", "1000001", "1011101", "1011101", "1011101", "1000001", "1111111"];

/** The "t" as QR modules: a 7-wide stem (25 tall) crossed by a 7-tall bar (19 wide). */
function qrModules() {
  const d: string[] = [];
  for (let r = 0; r < 25; r++) {
    for (let c = 0; c < 19; c++) {
      const stem = c >= 6 && c < 13;
      const bar = r >= 7 && r < 14;
      if (!stem && !bar) continue;
      const inFinder = (r0: number, c0: number) => r >= r0 && r < r0 + 7 && c >= c0 && c < c0 + 7;
      const finder = inFinder(0, 6) ? FINDER[r][c - 6] : inFinder(18, 6) ? FINDER[r - 18][c - 6] : null;
      const on = finder ? finder === "1" : r !== 7 && r !== 17 && ((r * 7 + c * 13 + r * c * 5) % 11) < 5;
      if (on) d.push(`M${c * M} ${r * M}h${M}v${M}h-${M}z`);
    }
  }
  return d.join("");
}

const P = "M20 96H104V112A122 122 0 1 1 104 318V430H20ZM142 172A43 43 0 1 0 142 258A43 43 0 1 0 142 172Z";
const H = "M332 330V14M332 330V222A80 80 0 0 1 492 222V330";
const BLADES = [0, 60, 120, 180, 240, 300];

export function Lettering() {
  return (
    <svg viewBox="0 0 1260 610" className={s.lettering} aria-hidden="true" focusable="false">
      <defs>
        <clipPath id="lp"><path d={P} clipRule="evenodd" /></clipPath>
        <clipPath id="lo"><path clipRule="evenodd" d="M1138 93a122 122 0 1 0 .01 0ZM1138 157a58 58 0 1 1-.01 0Z" /></clipPath>
        <clipPath id="lg"><circle cx="668" cy="215" r="76" /></clipPath>
        <radialGradient id="glass" cx=".36" cy=".3" r=".85">
          <stop offset="0" stopColor="#7FD6C8" />
          <stop offset=".35" stopColor="#1F7A78" />
          <stop offset="1" stopColor="#07201F" />
        </radialGradient>
      </defs>

      {/* p: a print with its white border */}
      <g className={s.letter}>
        <path d={P} fill="none" stroke="#F5F1E8" strokeWidth="16" strokeLinejoin="round" />
        <g clipPath="url(#lp)">
          <image className={s.zoom} href="/landing/ring.webp" x="-120" y="70" width="560" height="373" preserveAspectRatio="xMidYMid slice" />
        </g>
      </g>

      {/* h: colour negatives; they develop on hover */}
      <g className={s.letter}>
        <path d={H} fill="none" stroke="#DB6B2C" strokeWidth="88" />
        <g className={s.negative}>
          {[["fire", 30], ["bride", 104], ["sofa", 178], ["palms", 252]].map(([name, y]) => (
            <image key={name} href={`/landing/film-${name}.webp`} x="306" y={y} width="52" height="66" preserveAspectRatio="xMidYMid slice" />
          ))}
          <image href="/landing/film-hands.webp" x="466" y="252" width="52" height="66" preserveAspectRatio="xMidYMid slice" />
        </g>
        {/* sprocket holes along both edges */}
        <g fill="none" stroke="#0A0A0A" strokeWidth="8" strokeDasharray="8 10">
          <path d="M297 22V330M367 22V160M367 330V222A45 45 0 0 1 457 222V330M376 116A115 115 0 0 1 527 222V330" />
        </g>
      </g>

      {/* o: a lens; the iris closes on hover */}
      <g className={s.letter}>
        <circle cx="668" cy="215" r="122" fill="#2A2927" />
        <circle cx="668" cy="215" r="119" fill="none" stroke="#6E6A62" strokeWidth="5" />
        <circle cx="668" cy="215" r="104" fill="none" stroke="#F5F1E8" strokeWidth="11" strokeDasharray="2 8.89" />
        <circle cx="668" cy="215" r="88" fill="none" stroke="#C93A2B" strokeWidth="4" />
        <circle cx="668" cy="215" r="76" fill="url(#glass)" />
        <g clipPath="url(#lg)">
          {BLADES.map((a) => (
            <g key={a} transform={`rotate(${a} 668 215)`}>
              <path className={s.blade} d="M560 100H790L702 177H634L590 215Z" fill="#111110" stroke="#3B3A36" strokeWidth="1.5" />
            </g>
          ))}
        </g>
        <ellipse cx="642" cy="184" rx="22" ry="11" transform="rotate(-38 642 184)" fill="#F5F1E8" opacity=".75" />
      </g>

      {/* t: a QR card */}
      <g className={s.letter}>
        <path d="M876 20H980V108H1040V200H980V340H876V200H804V108H876Z" transform="translate(-8 -4)" fill="#F5F1E8" />
        <path d={qrModules()} transform="translate(806 20)" fill="#0A0A0A" />
      </g>

      {/* o: a picked photo */}
      <g className={s.letter}>
        <g clipPath="url(#lo)">
          <image className={s.zoom} href="/landing/marigold.webp" x="872" y="60" width="420" height="315" preserveAspectRatio="xMidYMid slice" />
        </g>
        <g className={s.tick}>
          <circle cx="1138" cy="215" r="42" fill="#D99A4E" />
          <path d="m1119 216 13 13 26-28" fill="none" stroke="#0A0A0A" strokeWidth="9" strokeLinecap="round" strokeLinejoin="round" />
        </g>
      </g>

      <text x="128" y="552" className={s.word} textLength="1124" lengthAdjust="spacingAndGlyphs">galleries</text>
    </svg>
  );
}
