# 17. Save my face for next time (guest face profile)

- Branch: `feature/saved-face-profile`
- Builder: Codex · Final review and merge: Claude
- Source: PH-20 ("As a guest, I want to scan my face once and reuse it when I sign in on any device")

## Goal
Today every "Find my photos" search needs a new five-angle scan (task 16). When done, after a successful scan a guest
can sign in or create a **guest account**, give separate consent, and save one private face profile (the ArcFace
embeddings of the accepted angles, encrypted, no photos). On any device, signed in, **Use my saved face** searches the
current shared gallery without the camera. Guests can replace or delete the profile and delete the account from
`/guest/account`. Guests who skip keep today's flow unchanged, no sign-in needed.

## Needs approval
- Changes or deletes existing data: **nothing**. The migration only creates two new empty tables. No existing row,
  column or selfie policy changes.
- Database: new tables `Guest` (email, password hash) and `GuestFaceProfile` (one per guest: encrypted embeddings,
  angle count, consent time, last used), migration `prisma/migrations/20270101000000_guest_face_profile/`.
- Data deleted by new code, only guest-owned rows: a guest deleting their profile or account; the hourly cron deleting
  profiles unused for 12 months (see "Bhavin decides").
- Payments: none.

## Context
- Search today: `searchFaceInGallery(slug, selfieFiles)` in `src/app/share/[slug]/actions.ts:400-596`. Steps 1-4
  (`:411-448`) check the `share_{slug}` cookie, the link (exists, owner not suspended, not expired,
  `faceSearchEnabled`), `faceIndexingEnabled` and that clusters exist. Then it makes one `FaceSearchSession` row per
  frame (`:457-464`), uploads frames (`:466-473`), loads only visible `FaceRecord`s outside hidden groups
  (`:478-489`), POSTs `/search` (`:510-530`), maps matches to photo IDs and saves them on the first row (`:541-595`).
  Threshold `FACE_SIMILARITY_THRESHOLD = 0.6` (`:380`).
- Face service `/search` (`services/face-service/main.py:504-548`): downloads each selfie key, `_detect_query_face`
  (`:482`), same-person guard `consistent_queries` (`utils/similarity.py:102`), then `_match_embeddings` (`:487`) on
  the kept `(Q,512)` array. Those kept embeddings are exactly "the matching data from the accepted angles".
- Modal: `src/app/share/[slug]/FindMyPhotosModal.tsx` steps `capture | scan | preview | searching | results | no-face`.
  `files` stays in state until `handleTryAgain` (`:143`), so the results step still has the scanned frames.
  `FaceScan` (`./FaceScan.tsx`, props `onDone(files) | onCancel | onUnavailable`) is reusable.
- Auth: NextAuth (`src/lib/auth.ts`, `src/proxy.ts`) is for photographers only: every signed-in `User` is sent to
  `/dashboard`, and `User` carries studio, plan and storage. So guests get **their own table and their own signed
  cookie**, not a NextAuth role. Pattern to copy: `src/lib/share-token.ts` (HMAC, `timingSafeEqual`). Brute-force
  pattern to copy: `verifyGalleryAccess` (`actions.ts:644-735`, `GalleryAccessAttempt`, 5 per key+IP per 15 min
  and a global cap, `clientIp`/`rateLimitKey` from `src/lib/client-ip.ts`).
- Secrets at rest: `encrypt`/`decrypt` in `src/lib/encryption.ts:19,42` (ENCRYPTION_KEY). Face embeddings are
  biometric data, so they are stored encrypted.
- Selfie photos: unchanged. Saving the profile sends the frames to the face service inline (base64) and stores only
  embeddings, so no new selfie copy lands in storage; the search's own selfies keep their 24 h deletion
  (`src/app/api/cron/cleanup-face-sessions/route.ts`).
- i18n: `Translations = typeof en`; every new key goes in `en.ts`, `gu.ts`, `ja.ts`
  (`src/lib/i18n/locales/`, `faceSearch` block at `en.ts:405`). Server: `getServerT()`; client: `useT()`.

## Files
- `prisma/schema.prisma` - models `Guest`, `GuestFaceProfile`.
- `prisma/migrations/20270101000000_guest_face_profile/migration.sql` - new, CREATE TABLE only.
- `services/face-service/main.py` - new `/embed-query`; `/search` also accepts `query_embeddings`.
- `services/face-service/tests/test_similarity.py` - no change needed; run it.
- `src/lib/guest-session.ts` - new: sign/verify guest token, `currentGuest()`, cookie set/clear.
- `scripts/check-guest-session.ts` - new assert self-check (run with `npx tsx`).
- `src/app/guest/actions.ts` - new `"use server"`: register, sign in, sign out, status, save, delete profile,
  delete account.
- `src/app/guest/account/page.tsx` + `src/app/guest/account/GuestAccountClient.tsx` - new account settings page.
- `src/components/GuestAuthForm.tsx` - new client form (sign in / create account), used by the modal and the page.
- `src/app/share/[slug]/actions.ts` - split `searchFaceInGallery` into two helpers, add `searchWithSavedFace(slug)`.
- `src/app/share/[slug]/FindMyPhotosModal.tsx` - "Use my saved face", "Save my face for next time", save steps.
- `src/app/api/cron/cleanup-face-sessions/route.ts` - also delete profiles unused for 12 months.
- `src/lib/i18n/locales/en.ts`, `gu.ts`, `ja.ts` - new `guestFace` block.

## Steps
1. **Schema + migration** (`npx prisma migrate dev --name guest_face_profile` in the dev container, then rename the
   folder to `20270101000000_guest_face_profile` if the timestamp differs, and check the SQL is CREATE only):
   ```prisma
   model Guest {
     id           String            @id @default(cuid())
     email        String            @unique   // stored trimmed + lowercase
     passwordHash String
     createdAt    DateTime          @default(now())
     updatedAt    DateTime          @updatedAt
     faceProfile  GuestFaceProfile?
   }
   model GuestFaceProfile {
     id         String   @id @default(cuid())
     guestId    String   @unique
     guest      Guest    @relation(fields: [guestId], references: [id], onDelete: Cascade)
     embeddings String   // encrypt(JSON number[][]): ArcFace vectors of the accepted angles, no photos
     angleCount Int
     consentAt  DateTime
     lastUsedAt DateTime @default(now())
     createdAt  DateTime @default(now())
     updatedAt  DateTime @updatedAt
     @@index([lastUsedAt])
   }
   ```
   A guest `email` may also exist in `User`: separate account types, no link between them.
2. **Face service** (`main.py`):
   - Pull the per-frame loop of `/search` into `async def _query_embeddings(raws: list[bytes], face_app) -> np.ndarray | None`
     (detect each frame, drop no-face frames, `consistent_queries`; `None` when no face).
   - `/search`: `selfie_s3_bucket: str = ""`, add `query_embeddings: list[list[float]] = []`. When given: 1 to 5
     vectors, each length 512 and finite, else 400; skip download/detect and match them directly. Otherwise today's
     key path (download, then `_query_embeddings`). Old callers get identical results.
   - New `POST /embed-query` (covered by the existing `X-API-Key` middleware, `main.py:275`): body `{ images_b64: list[str] }`,
     1 to 5, each decoded size <= 10 MiB, bad base64 -> 400. Returns
     `{ query_face_detected: bool, embeddings: list[list[float]], query_faces_used: int }` from `_query_embeddings`.
3. **`src/lib/guest-session.ts`** (server-only):
   - Token `guestId|exp|hmac`, HMAC-SHA256 with key `${NEXTAUTH_SECRET}|guest-session` (so a share token can never
     verify as a guest token), 30-day expiry, `timingSafeEqual`. `signGuestToken(id)`, `verifyGuestToken(token) -> id | null`.
   - Cookie `guest_session`: httpOnly, `secure` in production, `sameSite: "lax"`, `path: "/"`, maxAge 30 days.
     `setGuestCookie(id)`, `clearGuestCookie()`.
   - `currentGuest()`: verify cookie, then load the `Guest` row; a deleted guest -> `null`. Every guest action and the
     saved-face search call this; never trust an id sent by the client.
   - `scripts/check-guest-session.ts`: asserts that a fresh token verifies, a tampered id or signature fails, an
     expired token fails, and a valid `signShareToken("x")` does not verify as a guest token.
4. **`src/app/guest/actions.ts`** (`"use server"`, plain-English errors like the share actions):
   - `guestRegister(email, password)`: trim+lowercase email, basic `@` check, password >= 8 (same rule as
     `src/app/(auth)/register/actions.ts`), bcrypt 12, duplicate email -> error, then `setGuestCookie`.
   - `guestSignIn(email, password)`: rate limit like `verifyGalleryAccess`, reusing `GalleryAccessAttempt` with
     `slug = "guest:" + email` (5 per email+IP per 15 min, 50 per email), same error text for unknown email and wrong
     password, success clears that email+IP's attempts and sets the cookie (replacing any other guest's cookie).
   - `guestSignOut()`: `clearGuestCookie()`.
   - `getGuestFaceStatus()`: `{ signedIn: false } | { signedIn: true, email, profile: null | { savedAt, angleCount } }`.
     Never returns embeddings.
   - `saveFaceProfile(files: File[], consent: boolean)`: `currentGuest()` required; `consent !== true` -> error;
     validate files exactly like `searchFaceInGallery` (`actions.ts:407-414`); POST `/embed-query` with base64 frames;
     no face -> `{ error: "NO_FACE_DETECTED" }`; else `upsert` by `guestId` with
     `encrypt(JSON.stringify(embeddings))`, `angleCount = query_faces_used`, `consentAt = lastUsedAt = now`.
     Replace = the same upsert.
   - `deleteFaceProfile()`: `deleteMany({ where: { guestId } })`.
   - `deleteGuestAccount(password)`: re-check the password, `guest.delete` (profile cascades), `clearGuestCookie()`.
5. **`src/app/share/[slug]/actions.ts`**:
   - Move steps 1-4 of `searchFaceInGallery` into `async function faceSearchLink(slug)` ->
     `{ link, eventId } | { error }`, and steps 7-10 into
     `async function matchInGallery(link, eventId, sessionId, query: Record<string, unknown>)`, where `query` is
     merged into the `/search` body. `searchFaceInGallery` keeps its exact behaviour (validation first, then
     `faceSearchLink`, rows + upload, `matchInGallery({ selfie_s3_keys: keys, selfie_s3_bucket: SELFIE_BUCKET })`).
     Not exported (a `"use server"` file exports only actions).
   - New `searchWithSavedFace(slug)`: `faceSearchLink(slug)` first (share cookie + face search on: signing in grants
     no gallery access), then `currentGuest()` and its profile (none -> `{ error: "NO_SAVED_FACE" }`),
     one `FaceSearchSession` row with `selfieS3Key: null`, status `SEARCHING`, then
     `matchInGallery({ query_embeddings: JSON.parse(decrypt(profile.embeddings)) })`; on success set `lastUsedAt`.
     Same return shape as `searchFaceInGallery`.
6. **`src/components/GuestAuthForm.tsx`** (client): email + password, toggle "Sign in" / "Create guest account",
   calls `guestSignIn` / `guestRegister`, shows errors, `onSignedIn()` callback. No page navigation, so the modal
   keeps the scanned frames in memory. `autoComplete` set (`email`, `current-password` / `new-password`), labels
   tied to inputs.
7. **`FindMyPhotosModal.tsx`**:
   - On mount call `getGuestFaceStatus()`; keep the result in state (fetched per open, never cached across
     accounts).
   - Capture step: if a profile exists, show **Use my saved face** first (no camera, no checkbox; one line "Uses the
     face you saved. Manage it in account settings" with a link to `/guest/account`) -> `searching` ->
     `searchWithSavedFace(slug)` -> the existing results / no-face / error handling. The scan and upload buttons stay
     below, unchanged.
   - Track `source: "scan" | "upload" | "saved"`. On the results step, only when `source === "scan"`: a secondary
     button **Save my face for next time** (or **Replace my saved face** when one exists) and nothing else changes;
     ignoring it is "skip".
   - New step `save`: not signed in -> `GuestAuthForm`; signed in -> the consent panel: what is saved (face-matching
     data from your scan angles, not your photos), how long (until you delete it; removed automatically after 12
     months without use), how to delete (account settings, or delete the account), plus its **own** unticked
     checkbox, then **Save** -> `saveFaceProfile(files, true)` -> short "Saved" message with the account link.
     Errors stay on the step.
8. **`/guest/account`** (`page.tsx` server: `getServerT()`, `metadata.robots = { index: false }`; client part):
   signed out -> `GuestAuthForm` (then `router.refresh()`). Signed in -> email; profile status (saved date, angle
   count) or "No saved face"; **Replace with a new scan** (renders `FaceScan` from `@/app/share/[slug]/FaceScan`, then
   the same consent checkbox, then `saveFaceProfile`); **Delete saved face** (confirm); **Sign out**; **Delete
   account** (password field + confirm). Plain page styling like `src/app/(auth)/`; not added to `PUBLIC_PATHS`.
9. **Cron** `cleanup-face-sessions`: at the start (after the auth check, before the early return) add
   `db.guestFaceProfile.deleteMany({ where: { lastUsedAt: { lt: new Date(Date.now() - 365 * 864e5) } } })` and
   include `profilesDeleted` in both JSON responses.
10. **i18n**: new `guestFace` block in all three locales: `useSaved`, `useSavedHint`, `saveOffer`, `replaceOffer`,
    `consentTitle`, `consentWhat`, `consentHowLong`, `consentDelete`, `consentCheckbox`, `saveButton`, `saved`,
    `accountLink`, `signIn`, `createAccount`, `email`, `password`, `switchToSignIn`, `switchToCreate`,
    `accountTitle`, `profileSaved: (date: string, angles: number) => string`, `noProfile`, `replaceScan`,
    `deleteProfile`, `deleteProfileConfirm`, `signOut`, `deleteAccount`, `deleteAccountConfirm`, `signedInAs:
    (email: string) => string`. gu/ja translated, short and plain, no English left. Server error strings stay
    English like the rest of `actions.ts`.

## Do not touch
- NextAuth (`src/lib/auth.ts`, `src/proxy.ts`, `src/types/next-auth.d.ts`), `User`, photographer login/register.
- `FaceSearchSession` schema, the 24 h selfie deletion, `FACE_SIMILARITY_THRESHOLD`, `/index`, `/cluster`,
  `consistent_queries`, `FaceScan.tsx` (reuse only), `FacePrivacyNotice`.
- `next.config.ts`, `Dockerfile`, `docker-compose*.yml`; do not restart any `photohouse-*` container.
- Payments, prod data, `.env*`, secrets, DNS, AWS/R2, the tunnel.

## Checks
- `npx tsc --noEmit` clean · `npm run lint` not above 51 · build has `Route (app)` and lists `/guest/account`.
- `migration.sql` contains only `CREATE TABLE`, `CREATE INDEX`, `CREATE UNIQUE INDEX`, `ALTER TABLE ... ADD
  CONSTRAINT ... FOREIGN KEY` for the two new tables (`grep -Ei "drop|delete|update|alter table \"(User|FaceSearchSession)\""` returns nothing).
- `npx tsx scripts/check-guest-session.ts` passes.
- Python: `python3 -m py_compile services/face-service/main.py`, and the existing similarity test in a throwaway
  container (command in task 16 Checks).
- `grep -rn "embeddings" src/app/guest/actions.ts` shows no return of decrypted embeddings to the client.
- Manual (dev stack on :3000 if up, link with face search on):
  1. Without signing in: scan, search, results; "Save my face" is optional and everything works as before.
  2. Save as guest A (create account in the modal, tick consent, save). DB: one `GuestFaceProfile`, `embeddings` is
     ciphertext, no new object under `selfies/` from the save.
  3. Another browser: sign in as A, open the gallery, **Use my saved face** returns matches without the camera.
  4. Without the gallery's share cookie (or face search off on the link), `searchWithSavedFace` returns an error.
  5. Sign out: the modal no longer offers "Use my saved face". Sign in as guest B: no saved face offered; B cannot
     search with A's profile.
  6. `/guest/account`: replace with a new scan updates `updatedAt`; delete saved face -> row gone, "Use my saved
     face" gone; delete account -> `Guest` and profile rows gone, cookie cleared.
  7. 6 wrong passwords for one email -> locked message. All screens in en, gu, ja.
- Release (DevOps): migration (new tables only) and both images (app and face service) rebuilt. After deploy: a
  one-time scan still works; save + "Use my saved face" works on a real link.

## Done when
- A guest can save their face after a scan (sign in or create a guest account, separate consent) and later search
  any gallery they can already open with **Use my saved face**, on any device, without the camera.
- Skipping the save leaves today's flow unchanged; no sign-in is ever required for one-time scans or uploads.
- Replace, delete profile and delete account work from `/guest/account`; deletion removes the row at once.
- Signing out or switching guests never exposes the previous guest's profile.
- Stored face data is encrypted embeddings only; selfie photos still go after 24 h.

## Bhavin decides (defaults used above)
- Retention: kept until deleted, **removed after 12 months without use** (default). Alternative: no time limit.
- Guest sign-up ignores the "signups enabled" platform setting (that switch is for photographers). Default: ignore.
- No "forgot password" for guests in this card (needs an email flow); a guest who forgets makes a new account and the
  old profile ages out. Default: follow-up card if wanted.

## Risks
- Biometric data: encrypted with ENCRYPTION_KEY; rotating that key makes saved profiles unreadable (guests re-save).
  DB backups made by the release script keep deleted profiles until the backup itself is removed.
- A guest cookie stays valid for 30 days on a device; signing out clears it on that device only (no "sign out
  everywhere" in this card).
- A guest could save a face scanned from someone else; it only searches galleries they can already open, same as a
  one-time search today.
