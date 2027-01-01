import { requireSuperAdmin } from "@/lib/admin";
import { db } from "@/lib/db";
import { getCloudfrontSignedUrl } from "@/lib/cloudfront";
import { hiddenGroupIdsForEvent, isInGroups } from "@/lib/group-visibility";
import { explainPhoto, VERDICT_TEXT } from "@/lib/faceSearchDiagnosis";
import { scoreFacesForSelfies } from "@/lib/faceService";

type Params = Record<string, string | string[] | undefined>;
const expiredMessage = "Scan frames are deleted after 24 hours. Do a new scan on the gallery, then reload.";

export default async function FaceSearchPage({ searchParams }: { searchParams: Promise<Params> }) {
  await requireSuperAdmin();
  const params = await searchParams;
  const slug = typeof params.slug === "string" ? params.slug.trim() : "";
  const files = typeof params.files === "string" ? params.files : "";
  const names = files.split("\n").map(s => s.trim()).filter(Boolean);

  return <div className="space-y-6">
    <h1 className="text-lg font-semibold text-neutral-900">Face search diagnosis</h1>
    <form method="get" className="grid max-w-xl gap-4 rounded-xl border border-border bg-surface-card p-5">
      <label className="block space-y-1 text-sm font-medium text-neutral-700">Share link slug
        <input required name="slug" defaultValue={slug} className="block w-full rounded-lg border border-neutral-300 px-3 py-1.5 text-base text-neutral-900 focus:border-brand-500 focus:outline-none sm:text-sm" />
      </label>
      <label className="block space-y-1 text-sm font-medium text-neutral-700">Expected file names (one per line, up to 20)
        <textarea name="files" rows={4} defaultValue={files} className="block w-full rounded-lg border border-neutral-300 px-3 py-1.5 text-base text-neutral-900 focus:border-brand-500 focus:outline-none sm:text-sm" />
      </label>
      <button className="justify-self-start rounded-lg bg-neutral-900 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-neutral-700">Check latest completed scan</button>
    </form>
    {names.length > 20 ? <p className="text-sm text-neutral-700">Enter at most 20 file names.</p>
      : slug && <Report slug={slug} files={[...new Set(names)]} />}
  </div>;
}

async function Report({ slug, files }: { slug: string; files: string[] }) {
  const link = await db.sharedLink.findUnique({
    where: { slug },
    select: { id: true, groupVisibilityOverrides: true, event: { select: { id: true } } },
  });
  if (!link) return <p className="text-sm text-neutral-700">Unknown share link.</p>;
  const eventId = link.event.id;
  const scan = await db.faceSearchSession.findFirst({
    where: { slug, eventId, status: "DONE" },
    orderBy: { createdAt: "desc" },
    select: { matchedPhotoIds: true, createdAt: true, expiresAt: true },
  });
  const found = new Set(Array.isArray(scan?.matchedPhotoIds)
    ? scan.matchedPhotoIds.filter((id): id is string => typeof id === "string") : []);
  const time = scan?.createdAt.getTime() ?? 0;
  const frames = scan ? await db.faceSearchSession.findMany({
    where: {
      slug, eventId, selfieS3Key: { not: null },
      createdAt: { gte: new Date(time - 5000), lte: new Date(time + 5000) },
    },
    select: { selfieS3Key: true, expiresAt: true, status: true },
  }) : [];
  const keys = frames.flatMap(f => f.selfieS3Key ? [f.selfieS3Key] : []);
  const hiddenGroups = await hiddenGroupIdsForEvent(eventId, link.groupVisibilityOverrides);
  const photos = await db.photo.findMany({
    where: { eventId, OR: [
      { id: { in: [...found] } },
      { status: "READY", filename: { in: files } },
    ] },
    orderBy: { filename: "asc" },
    select: {
      id: true, filename: true, groupId: true, status: true,
      faceRecords: { where: { eventId }, select: {
        id: true, confidence: true, boundingBoxX1: true, boundingBoxX2: true,
        embedding: true, cropS3Key: true, faceCluster: { select: { isHidden: true } },
      } },
    },
  });
  const records = photos.flatMap(p => p.faceRecords);
  let scores = new Map<string, number>();
  let message = "";
  const expired = scan && scan.expiresAt < new Date();
  if (!scan) message = "No completed scan available. " + expiredMessage;
  else if (expired || !keys.length) message = expiredMessage;
  // A single createMany shares one expiry. Never combine nearby guest scans.
  else if (keys.length > 5 || frames.filter(f => f.status === "DONE").length !== 1 ||
    frames.some(f => f.expiresAt.getTime() !== scan.expiresAt.getTime())) {
    message = "Overlapping scans. Run a new scan and reload to see scores.";
  } else if (records.length) {
    try {
      scores = await scoreFacesForSelfies(keys, process.env.S3_BUCKET!, eventId, records);
      if (!scores.size) message = "No face detected in the scan.";
    } catch {
      // Service errors can contain private storage keys.
      message = "Could not rescore the scan. Retry or run a new scan on the gallery.";
    }
  }

  return <section className="space-y-4">
    {scan && <p className="text-sm text-neutral-700">Latest completed scan on this link · {scan.createdAt.toUTCString()} · {keys.length} frames ·
      {expired ? " Expired" : " Expires " + scan.expiresAt.toUTCString()}
      <strong className="block text-neutral-900">This may be another guest&apos;s scan. If the time is not yours, scan again and reload.</strong></p>}
    {message && <p role="status" className="text-sm text-neutral-700">{message}</p>}
    {files.map(name => {
      const count = photos.filter(p => p.filename === name && p.status === "READY").length;
      return count === 1 ? null : <p key={name} className="text-sm text-status-warning">{name} — {count ? `${count} matching photos` : "No ready photo found"}</p>;
    })}
    <div className="overflow-x-auto rounded-xl border border-border bg-surface-card shadow-sm">
      <table className="min-w-full text-sm">
        <thead><tr className="border-b border-neutral-100 bg-neutral-50">{["File", "Found", "Explanation", "Faces", "Rescored / 0.60", "Detection", "Width", "Best face"].map(title =>
          <th key={title} className="px-4 py-3 text-left text-xs font-semibold text-neutral-500">{title}</th>)}</tr></thead>
        <tbody>{photos.map(photo => {
          const matched = found.has(photo.id);
          const { verdict, best } = explainPhoto({
            found: matched,
            hiddenFromLink: isInGroups(photo.groupId, hiddenGroups),
            faces: photo.faceRecords.map(f => ({
              hidden: f.faceCluster?.isHidden ?? false,
              confidence: f.confidence, widthPx: f.boundingBoxX2 - f.boundingBoxX1,
              score: scores.get(f.id) ?? null, crop: f.cropS3Key,
            })),
          });
          const url = best?.crop && getCloudfrontSignedUrl(best.crop);
          return <tr key={photo.id} className="border-t border-neutral-100">
            <td className="px-4 py-3 text-neutral-700">{photo.filename}</td><td className="px-4 py-3 text-neutral-700">{scan ? matched ? "Yes" : "No" : "—"}</td>
            <td className="px-4 py-3 text-neutral-700">{VERDICT_TEXT[verdict]}</td><td className="px-4 py-3 text-neutral-700">{photo.faceRecords.length}</td>
            <td className="px-4 py-3 text-neutral-700">{best?.score?.toFixed(3) ?? "—"}</td><td className="px-4 py-3 text-neutral-700">{best?.confidence.toFixed(2) ?? "—"}</td>
            <td className="px-4 py-3 text-neutral-700">{best ? Math.round(best.widthPx) + " px" : "—"}</td>
            <td className="px-4 py-3 text-neutral-700">{url && (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={url} alt="Best face" width={72} height={72} loading="lazy" referrerPolicy="no-referrer" />
            )}</td>
          </tr>;
        })}</tbody>
      </table>
    </div>
    <p className="text-xs text-neutral-500">Score is how close the face is to your scan (0.60 needed). The system does not
      measure beard or head angle: compare the crops of found and missed photos. A missing face record can also mean
      indexing failed or never ran. Rescan the event’s faces and verify indexing succeeded for that photo
      to rule this out. A turned or tilted head, small face, blur or obstruction can reduce detection confidence.
      Without scores, the crop shows the highest-confidence detection and may be someone else.</p>
  </section>;
}
