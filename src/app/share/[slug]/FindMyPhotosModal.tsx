"use client";

import { createPortal } from "react-dom";
import { useEffect, useRef, useState } from "react";
import { useT } from "@/lib/i18n";
import { searchFaceInGallery } from "./actions";
import { FacePrivacyNotice } from "@/components/FacePrivacyNotice";

// ─── Types ────────────────────────────────────────────────────────────────────

type Step = "capture" | "preview" | "searching" | "results" | "no-face";

interface Props {
  slug: string;
  totalPhotos: number;
  onFilter: (photoIds: string[] | null) => void;
  onClose: () => void;
}

// ─── Icons ────────────────────────────────────────────────────────────────────

function XIcon() {
  return (
    <svg className="h-5 w-5" viewBox="0 0 20 20" fill="currentColor">
      <path d="M6.28 5.22a.75.75 0 0 0-1.06 1.06L8.94 10l-3.72 3.72a.75.75 0 1 0 1.06 1.06L10 11.06l3.72 3.72a.75.75 0 1 0 1.06-1.06L11.06 10l3.72-3.72a.75.75 0 0 0-1.06-1.06L10 8.94 6.28 5.22Z" />
    </svg>
  );
}

function SpinnerIcon() {
  return (
    <svg className="h-8 w-8 animate-spin text-brand-700" viewBox="0 0 24 24" fill="none">
      <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
      <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 0 1 8-8v4l3-3-3-3v4a8 8 0 1 0 8 8h-4l3 3 3-3h-4a8 8 0 0 1-8 8A8 8 0 0 1 4 12Z" />
    </svg>
  );
}

function CameraIcon() {
  return (
    <svg className="h-5 w-5" viewBox="0 0 24 24" fill="currentColor">
      <path d="M12 15.2A3.2 3.2 0 1 0 12 8.8a3.2 3.2 0 0 0 0 6.4Z" />
      <path d="M9 3 7.17 5H4a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2h-3.17L15 3H9Zm3 15a5 5 0 1 1 0-10 5 5 0 0 1 0 10Z" />
    </svg>
  );
}

function UploadIcon() {
  return (
    <svg className="h-5 w-5" viewBox="0 0 20 20" fill="currentColor">
      <path d="M9.25 13.25a.75.75 0 0 0 1.5 0V4.636l2.955 3.129a.75.75 0 0 0 1.09-1.03l-4.25-4.5a.75.75 0 0 0-1.09 0l-4.25 4.5a.75.75 0 1 0 1.09 1.03L9.25 4.636v8.614Z" />
      <path d="M3.5 12.75a.75.75 0 0 0-1.5 0v2.5A2.75 2.75 0 0 0 4.75 18h10.5A2.75 2.75 0 0 0 18 15.25v-2.5a.75.75 0 0 0-1.5 0v2.5c0 .69-.56 1.25-1.25 1.25H4.75c-.69 0-1.25-.56-1.25-1.25v-2.5Z" />
    </svg>
  );
}

// ─── Component ────────────────────────────────────────────────────────────────

export function FindMyPhotosModal({ slug, totalPhotos, onFilter, onClose }: Props) {
  const t = useT();
  const fs = t.faceSearch;

  const [step, setStep] = useState<Step>("capture");
  const [agreed, setAgreed] = useState(false);
  const [selfieFile, setSelfieFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [matchCount, setMatchCount] = useState(0);
  const [error, setError] = useState<string | null>(null);

  const cameraInputRef = useRef<HTMLInputElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Revoke object URL when file changes or modal unmounts
  useEffect(() => {
    return () => {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
    };
  }, [previewUrl]);

  // Close on Escape
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") onClose();
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  // Lock body scroll while modal is open
  useEffect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { document.body.style.overflow = prev; };
  }, []);

  function handleFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    setSelfieFile(file);
    setPreviewUrl(URL.createObjectURL(file));
    setError(null);
    setAgreed(false);
    setStep("capture"); // stay on capture to agree, then proceed to preview
  }

  function handleAgreeAndContinue() {
    if (!selfieFile) return;
    setAgreed(true);
    setStep("preview");
  }

  async function handleSearch() {
    if (!selfieFile) return;
    setError(null);
    setStep("searching");

    let result;
    try {
      result = await searchFaceInGallery(slug, selfieFile);
    } catch {
      setError(fs.errorSearch);
      setStep("preview");
      return;
    }

    if (result.error === "NO_FACE_DETECTED") {
      setStep("no-face");
      return;
    }

    if (result.error) {
      setError(result.error);
      setStep("preview");
      return;
    }

    const photoIds = result.matchedPhotoIds ?? [];
    setMatchCount(photoIds.length);
    // Pass matched IDs to parent even when empty so gallery clears any prior filter
    onFilter(photoIds.length > 0 ? photoIds : null);
    setStep("results");
  }

  function handleTryAgain() {
    setSelfieFile(null);
    if (previewUrl) { URL.revokeObjectURL(previewUrl); setPreviewUrl(null); }
    setAgreed(false);
    setError(null);
    setStep("capture");
    // Reset file inputs so the same file can be re-selected
    if (cameraInputRef.current) cameraInputRef.current.value = "";
    if (fileInputRef.current) fileInputRef.current.value = "";
  }

  function handleViewAll() {
    onFilter(null);
    onClose();
  }

  const modal = (
    <div className="fixed inset-0 z-60 flex flex-col justify-end sm:items-center sm:justify-center sm:p-4">
      {/* Backdrop */}
      <div
        className="absolute inset-0 bg-black/60 backdrop-blur-sm"
        onClick={onClose}
        aria-hidden="true"
      />

      {/* Panel — bottom sheet on mobile (90vh), centered modal on sm+ */}
      <div className="relative z-10 max-h-[90vh] w-full overflow-y-auto pb-[env(safe-area-inset-bottom)] rounded-t-2xl shadow-2xl sm:max-w-sm sm:rounded-2xl" style={{ background: 'var(--theme-surface)' }}>
        {/* Header */}
        <div className="flex items-center justify-between border-b px-5 py-4" style={{ borderColor: 'var(--theme-border)' }}>
          <h2 className="text-base font-semibold" style={{ color: 'var(--theme-text)' }}>
            {fs.modalTitle}
          </h2>
          <button
            onClick={onClose}
            aria-label={t.common.close_aria}
            className="rounded-lg p-1.5 transition-colors hover:bg-[var(--g-surface-2)]"
            style={{ color: 'var(--theme-text-muted)' }}
          >
            <XIcon />
          </button>
        </div>

        {/* Body */}
        <div className="px-5 py-5">

          {/* ── Step 1: Capture ── */}
          {step === "capture" && (
            <div className="space-y-5">
              {/* Selfie preview (if already picked a file) */}
              {previewUrl && (
                <div className="overflow-hidden rounded-xl" style={{ background: 'var(--g-surface-2)' }}>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={previewUrl}
                    alt="Your selfie"
                    className="mx-auto max-h-[280px] w-full object-contain"
                  />
                </div>
              )}

              {/* Camera / Upload buttons — always side-by-side */}
              {!previewUrl && (
                <div className="grid grid-cols-2 gap-3">
                  <button
                    onClick={() => cameraInputRef.current?.click()}
                    className="flex min-h-[64px] flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed border-[var(--theme-border)] px-3 py-4 text-sm font-medium text-[var(--theme-text-muted)] transition-colors hover:border-brand-400 hover:bg-brand-50 hover:text-brand-700"
                  >
                    <CameraIcon />
                    {fs.cameraButton}
                  </button>
                  <button
                    onClick={() => fileInputRef.current?.click()}
                    className="flex min-h-[64px] flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed border-[var(--theme-border)] px-3 py-4 text-sm font-medium text-[var(--theme-text-muted)] transition-colors hover:border-brand-400 hover:bg-brand-50 hover:text-brand-700"
                  >
                    <UploadIcon />
                    {fs.uploadButton}
                  </button>
                </div>
              )}

              {/* Privacy notice + consent checkbox */}
              <FacePrivacyNotice checked={agreed} onChange={setAgreed} />

              {/* Agree button — only shown after a file is selected; disabled until checkbox ticked */}
              {selfieFile && (
                <button
                  onClick={handleAgreeAndContinue}
                  disabled={!agreed}
                  className="w-full rounded-xl px-4 py-2.5 text-sm font-semibold transition-colors disabled:opacity-40 disabled:cursor-not-allowed g-accent-bg g-on-accent hover:opacity-90"
                >
                  {fs.agreeButton}
                </button>
              )}

              {/* Change photo link if file already selected */}
              {previewUrl && (
                <button
                  onClick={handleTryAgain}
                  className="w-full text-center text-xs underline-offset-2 hover:underline"
                  style={{ color: 'var(--theme-text-muted)' }}
                >
                  {fs.changePhoto}
                </button>
              )}
            </div>
          )}

          {/* ── Step 2: Preview / Confirm ── */}
          {step === "preview" && previewUrl && (
            <div className="space-y-4">
              <p className="text-sm font-medium" style={{ color: 'var(--theme-text-muted)' }}>
                {fs.previewTitle}
              </p>
              <div className="overflow-hidden rounded-xl" style={{ background: 'var(--g-surface-2)' }}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={previewUrl}
                  alt="Your selfie preview"
                  className="mx-auto max-h-[280px] w-full object-contain"
                />
              </div>
              <p className="text-xs" style={{ color: 'var(--theme-text-muted)' }}>{fs.previewHint}</p>
              {error && (
                <p className="rounded-lg px-3 py-2 text-xs" style={{ background: 'rgba(239, 68, 68, 0.08)', color: '#ef4444' }}>
                  {error}
                </p>
              )}
              <button
                onClick={handleSearch}
                className="flex h-12 w-full items-center justify-center rounded-xl text-sm font-semibold transition-colors g-accent-bg g-on-accent hover:opacity-90"
              >
                {fs.searchButton}
              </button>
              <button
                onClick={handleTryAgain}
                className="w-full text-center text-xs underline-offset-2 hover:underline"
                style={{ color: 'var(--theme-text-muted)' }}
              >
                {fs.changePhoto}
              </button>
            </div>
          )}

          {/* ── Step 3: Searching ── */}
          {step === "searching" && (
            <div className="flex flex-col items-center gap-4 py-6">
              <SpinnerIcon />
              <div className="text-center">
                <p className="text-sm font-semibold" style={{ color: 'var(--theme-text)' }}>
                  {fs.searching}
                </p>
                <p className="mt-1 text-xs" style={{ color: 'var(--theme-text-muted)' }}>
                  {fs.searchingMessage(totalPhotos)}
                </p>
              </div>
            </div>
          )}

          {/* ── Step 4: Results (found or empty) ── */}
          {step === "results" && (
            <div className="space-y-5">
              <div className="py-2 text-center">
                <p className="text-4xl">
                  {matchCount > 0 ? "\uD83C\uDF89" : "\uD83D\uDD0D"}
                </p>
                <p className="mt-3 text-xl font-semibold" style={{ color: 'var(--theme-text)' }}>
                  {fs.resultsTitle(matchCount)}
                </p>
                <p className="mt-1 text-sm" style={{ color: 'var(--theme-text-muted)' }}>
                  {fs.resultsSubtitle(matchCount)}
                </p>
              </div>
              {matchCount > 0 ? (
                <div className="space-y-2.5">
                  <button
                    onClick={onClose}
                    className="flex h-12 w-full items-center justify-center rounded-xl text-sm font-semibold transition-colors g-accent-bg g-on-accent hover:opacity-90"
                  >
                    {fs.viewMatched}
                  </button>
                  <button
                    onClick={handleViewAll}
                    className="w-full rounded-xl border px-4 py-2.5 text-sm font-medium transition-colors hover:bg-[var(--g-surface-2)]"
                    style={{ borderColor: 'var(--theme-border)', color: 'var(--theme-text)' }}
                  >
                    {fs.viewAll}
                  </button>
                </div>
              ) : (
                <button
                  onClick={handleTryAgain}
                  className="flex h-12 w-full items-center justify-center rounded-xl text-sm font-semibold transition-colors g-accent-bg g-on-accent hover:opacity-90"
                >
                  {fs.tryAgain}
                </button>
              )}
            </div>
          )}

          {/* ── No face detected ── */}
          {step === "no-face" && (
            <div className="space-y-5">
              <div className="py-2 text-center">
                <p className="text-4xl">\u274C</p>
                <p className="mt-3 text-lg font-semibold" style={{ color: 'var(--theme-text)' }}>
                  {fs.noFaceTitle}
                </p>
                <p className="mt-1 text-sm" style={{ color: 'var(--theme-text-muted)' }}>
                  {fs.noFaceBody}
                </p>
              </div>
              <button
                onClick={handleTryAgain}
                className="flex h-12 w-full items-center justify-center rounded-xl text-sm font-semibold transition-colors g-accent-bg g-on-accent hover:opacity-90"
              >
                {fs.tryAgain}
              </button>
            </div>
          )}

        </div>

        {/* Hidden file inputs */}
        <input
          ref={cameraInputRef}
          type="file"
          accept="image/*"
          capture="user"
          className="sr-only"
          onChange={handleFileChange}
          aria-hidden="true"
          tabIndex={-1}
        />
        <input
          ref={fileInputRef}
          type="file"
          accept="image/*"
          className="sr-only"
          onChange={handleFileChange}
          aria-hidden="true"
          tabIndex={-1}
        />
      </div>
    </div>
  );

  return createPortal(modal, document.body);
}
