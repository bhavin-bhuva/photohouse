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

  return <main className="space-y-6 p-6">
    <h1 className="text-2xl font-semibold">Face search diagnosis</h1>
    <form method="get" className="grid max-w-xl gap-4">
      <label>Share link slug
        <input required name="slug" defaultValue={slug} className="block w-full rounded border p-2" />
      </label>
      <label>Expected file names (one per line, up to 20)
        <textarea name="files" rows={4} defaultValue={files} className="block w-full rounded border p-2" />
      </label>
      <button className="justify-self-start rounded bg-black px-4 py-2 text-white">Check latest completed scan</button>
    </form>
    {names.length > 20 ? <p>Enter at most 20 file names.</p>
      : slug && <Report slug={slug} files={[...new Set(names)]} />}
  </main>;
}

async function Report({ slug, files }: { slug: string; files: string[] }) {
  const link = await db.sharedLink.findUnique({
    where: { slug },
    select: { id: true, groupVisibilityOverrides: true, event: { select: { id: true } } },
  });
  if (!link) return <p>Unknown share link.</p>;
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
    {scan && <p>Latest completed scan on this link · {scan.createdAt.toUTCString()} · {keys.length} frames ·
      {expired ? " Expired" : " Expires " + scan.expiresAt.toUTCString()}
      <strong className="block">This may be another guest&apos;s scan. If the time is not yours, scan again and reload.</strong></p>}
    {message && <p role="status">{message}</p>}
    {files.map(name => {
      const count = photos.filter(p => p.filename === name && p.status === "READY").length;
      return count === 1 ? null : <p key={name}>{name} — {count ? `${count} matching photos` : "No ready photo found"}</p>;
    })}
    <div className="overflow-x-auto">
      <table className="w-full text-left text-sm [&_td]:p-3 [&_th]:p-3">
        <thead><tr>{["File", "Found", "Explanation", "Faces", "Rescored / 0.60", "Detection", "Width", "Best face"].map(title =>
          <th key={title}>{title}</th>)}</tr></thead>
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
          return <tr key={photo.id} className="border-t">
            <td>{photo.filename}</td><td>{scan ? matched ? "Yes" : "No" : "—"}</td>
            <td>{VERDICT_TEXT[verdict]}</td><td>{photo.faceRecords.length}</td>
            <td>{best?.score?.toFixed(3) ?? "—"}</td><td>{best?.confidence.toFixed(2) ?? "—"}</td>
            <td>{best ? Math.round(best.widthPx) + " px" : "—"}</td>
            <td>{url && (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={url} alt="Best face" width={72} height={72} loading="lazy" referrerPolicy="no-referrer" />
            )}</td>
          </tr>;
        })}</tbody>
      </table>
    </div>
    <p className="text-sm">Score is how close the face is to your scan (0.60 needed). The system does not
      measure beard or head angle: compare the crops of found and missed photos. A missing face record can also mean
      indexing failed or never ran. Rescan the event’s faces and verify indexing succeeded for that photo
      to rule this out. A turned or tilted head, small face, blur or obstruction can reduce detection confidence.
      Without scores, the crop shows the highest-confidence detection and may be someone else.</p>
  </section>;
}
