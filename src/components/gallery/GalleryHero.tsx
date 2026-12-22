// Gallery hero, shared by the customer page and the photographer preview.
// The cover photo fills it edge to edge; without one (and no brand colour) the
// title sits quietly on the gallery theme's own background.

type Props = {
  coverUrl: string | null;
  brandColor: string | null;
  logoUrl: string | null;
  studioName: string | null;
  title: string;
  date: string;
  photoCount: string;
  size: string | null;
  description: string | null;
};

export function GalleryHero({ coverUrl, brandColor, logoUrl, studioName, title, date, photoCount, size, description }: Props) {
  const heroBg = !coverUrl && brandColor ? { backgroundColor: brandColor } : undefined;
  const onImage = Boolean(coverUrl || brandColor);
  const mark = logoUrl ? (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={logoUrl} alt={studioName ?? ""} className="h-10 w-10 shrink-0 rounded-lg object-cover" />
  ) : null;
  const meta = (
    <p
      className="mt-2 flex flex-wrap items-center gap-x-2 font-mono text-xs tabular-nums"
      style={onImage ? { color: "rgba(255,255,255,0.75)" } : { color: "var(--theme-text-muted)" }}
    >
      <span>{date}</span>
      <span aria-hidden="true">·</span>
      <span>{photoCount}</span>
      {size && (
        <>
          <span aria-hidden="true">·</span>
          <span>{size}</span>
        </>
      )}
    </p>
  );
  const text = (
    <div className="flex items-end gap-4">
      {mark}
      <div className="min-w-0">
        {studioName && (
          <p className="text-sm" style={onImage ? { color: "rgba(255,255,255,0.8)" } : { color: "var(--theme-text-muted)" }}>
            {studioName}
          </p>
        )}
        <h1
          className="text-3xl font-medium tracking-tight sm:text-4xl"
          style={onImage ? { color: "#fff" } : { color: "var(--theme-text)" }}
        >
          {title}
        </h1>
        {meta}
        {description && (
          <p
            className="mt-3 max-w-xl text-sm"
            style={onImage ? { color: "rgba(255,255,255,0.8)" } : { color: "var(--theme-text-muted)" }}
          >
            {description}
          </p>
        )}
      </div>
    </div>
  );
  return onImage ? (
    <header className="relative flex min-h-[56vh] items-end overflow-hidden sm:min-h-[64vh]" style={heroBg}>
      {coverUrl && (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={coverUrl} alt="" aria-hidden="true" className="absolute inset-0 h-full w-full object-cover" />
      )}
      {/* Scrim only where the text sits */}
      <div className="absolute inset-x-0 bottom-0 h-2/3 bg-gradient-to-t from-black/70 to-transparent" />
      <div className="relative z-10 mx-auto w-full max-w-6xl px-4 pb-8 sm:px-8 sm:pb-12">{text}</div>
    </header>
  ) : (
    <header style={{ borderBottom: "1px solid var(--theme-border)" }}>
      <div className="mx-auto w-full max-w-6xl px-4 pb-8 pt-[calc(4rem+env(safe-area-inset-top))] sm:px-8 sm:pt-24">{text}</div>
    </header>
  );
}
