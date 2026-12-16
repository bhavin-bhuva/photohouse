"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { getPresignedCoverUploadUrl } from "@/lib/s3";
import { setCoverPhotoAction } from "./actions";
import { useT } from "@/lib/i18n";

function CameraIcon() {
  return (
    <svg className="h-4 w-4" viewBox="0 0 20 20" fill="currentColor">
      <path
        fillRule="evenodd"
        d="M1 8a2 2 0 0 1 2-2h.93a2 2 0 0 0 1.664-.89l.812-1.22A2 2 0 0 1 8.07 3h3.86a2 2 0 0 1 1.664.89l.812 1.22A2 2 0 0 0 16.07 6H17a2 2 0 0 1 2 2v7a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8Zm13.5 3a4.5 4.5 0 1 1-9 0 4.5 4.5 0 0 1 9 0ZM10 14a3 3 0 1 0 0-6 3 3 0 0 0 0 6Z"
        clipRule="evenodd"
      />
    </svg>
  );
}

function SpinnerIcon() {
  return (
    <svg className="h-4 w-4 animate-spin" viewBox="0 0 24 24" fill="none">
      <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
      <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 0 1 8-8v4l3-3-3-3v4a8 8 0 1 0 8 8h-4l3 3 3-3h-4a8 8 0 0 1-8 8A8 8 0 0 1 4 12Z" />
    </svg>
  );
}

export function CoverPhotoUpload({
  eventId,
  currentCoverUrl,
}: {
  eventId: string;
  currentCoverUrl: string | null;
}) {
  // Optimistic preview — replaced with the server-refreshed URL after upload
  const t = useT();
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);
  const router = useRouter();

  const displayUrl = previewUrl ?? currentCoverUrl;

  async function handleFile(file: File) {
    if (!file.type.startsWith("image/")) {
      setError(t.coverPhoto.errorInvalidFile);
      return;
    }

    // Show an instant local preview while the upload is in-flight
    const objectUrl = URL.createObjectURL(file);
    setPreviewUrl(objectUrl);
    setUploading(true);
    setError("");

    try {
      // 1. Get presigned PUT URL
      const presigned = await getPresignedCoverUploadUrl(eventId, file.name, file.type, file.size);
      if ("error" in presigned) throw new Error(presigned.error);

      // 2. PUT to S3
      const res = await fetch(presigned.url, {
        method: "PUT",
        body: file,
        headers: { "Content-Type": file.type },
      });
      if (!res.ok) throw new Error(`Upload failed (${res.status}).`);

      // 3. Save the key to the DB
      const saved = await setCoverPhotoAction(eventId, presigned.key);
      if (saved.error) throw new Error(saved.error);

      // Clear optimistic preview so the refreshed server URL takes over
      setPreviewUrl(null);
      // Refresh server data — the page will re-render with the real signed URL
      router.refresh();
    } catch (err) {
      setError((err as Error).message);
      setPreviewUrl(null); // revert optimistic preview on error
    } finally {
      setUploading(false);
      URL.revokeObjectURL(objectUrl);
      // Reset file input so the same file can be re-selected after an error
      if (inputRef.current) inputRef.current.value = "";
    }
  }

  // No cover yet: a slim row instead of an empty band
  if (!displayUrl) {
    return (
      <div className="border-b border-neutral-200 dark:border-white/[0.08]">
        <div className="mx-auto flex h-14 max-w-6xl items-center justify-between gap-4 px-4 sm:px-10">
          <p className="text-sm text-neutral-500 dark:text-neutral-400">{t.coverPhoto.noCover}</p>
          <button
            onClick={() => inputRef.current?.click()}
            disabled={uploading}
            className="inline-flex h-8 items-center gap-2 rounded-lg border border-neutral-200 px-3 text-sm text-neutral-700 transition-colors hover:bg-neutral-100 disabled:opacity-50 dark:border-white/[0.10] dark:text-neutral-200 dark:hover:bg-white/[0.06]"
          >
            {uploading ? <SpinnerIcon /> : <CameraIcon />}
            {uploading ? t.coverPhoto.uploading : t.coverPhoto.addButton}
          </button>
          {error && <p className="text-sm text-status-error">{error}</p>}
          <input
            ref={inputRef}
            type="file"
            accept="image/*"
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) handleFile(file);
            }}
          />
        </div>
      </div>
    );
  }

  return (
    <div className="group relative h-56 w-full overflow-hidden bg-neutral-100 dark:bg-neutral-950 sm:h-72">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={displayUrl} alt={t.coverPhoto.altText} className="h-full w-full object-cover" />

      {/* Uploading progress overlay */}
      {uploading && (
        <div className="absolute inset-0 flex items-center justify-center bg-black/40">
          <div className="flex items-center gap-2 rounded-lg bg-white/90 px-4 py-2.5 text-sm font-medium text-neutral-900">
            <SpinnerIcon />
            {t.coverPhoto.uploading}
          </div>
        </div>
      )}

      {/* Change — visible on hover or keyboard focus */}
      {!uploading && (
        <button
          onClick={() => inputRef.current?.click()}
          className="absolute bottom-3 right-3 flex items-center gap-2 rounded-lg bg-black/60 px-3 py-2 text-sm text-white opacity-0 transition-opacity hover:bg-black/75 focus-visible:opacity-100 group-hover:opacity-100"
        >
          <CameraIcon />
          {t.coverPhoto.changeButton}
        </button>
      )}

      {/* Error */}
      {error && (
        <p className="absolute bottom-3 left-3 rounded-lg bg-black/70 px-3 py-1.5 text-sm text-white">
          {error}
        </p>
      )}

      {/* Hidden file input */}
      <input
        ref={inputRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) handleFile(file);
        }}
      />
    </div>
  );
}
