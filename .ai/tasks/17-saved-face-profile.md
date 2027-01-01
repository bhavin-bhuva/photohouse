# 17. Customer accounts: my events and saved face

- Branch: `feature/saved-face-profile`
- Builder: Codex · Final review and merge: Claude
- Source: PH-20 ("scan my face once and reuse it when I sign in on any device"). Bhavin, 2027-01-01: "We will not
  call them guests, they are our individual users ... end customers who have either been to 1 event or multiple;
  once they login all shared events will be displayed to them."

## Goal
Gallery visitors (end customers) can create a **customer account** (email + password). When they are signed in:
1. **My events**: every shared gallery they have opened while signed in is listed on `/account`, on any device, and
   reopens without typing the PIN/password again while the link is still valid.
2. **Saved face**: after a successful scan they can, with separate consent, save one private face profile
   (encrypted ArcFace embeddings of the accepted angles, no photos) and later search with **Use my saved face**
   without the camera.
Visitors who never sign in keep today's flow exactly. Wording everywhere: "your account", never "guest".

## Needs approval
- Changes or deletes existing data: **nothing**. The migration only creates three new empty tables. No existing row,
  column or selfie policy changes.
- Database: new tables `Customer` (email, password hash), `CustomerFaceProfile` (one per customer: encrypted
  embeddings, angle count, consent time, last used) and `CustomerEventAccess` (customer + shared link they opened),
  migration `prisma/migrations/20270101000000_customer_accounts/`.
- Data deleted by new code, only customer-owned rows: a customer deleting their saved face or account; the hourly
  cron deleting face profiles unused for 12 months (see "Bhavin decides"). Deleting a shared link or event removes its
  `CustomerEventAccess` rows (cascade).
- Payments: none.

## Context
- Access today: `/share/[slug]/page.tsx` checks the `share_{slug}` cookie (`hasAccess`); without it NONE links go to
  `/api/share-grant/[slug]` (sets the cookie, `src/app/api/share-grant/[slug]/route.ts`), PIN/PASSWORD show a form
  that calls `verifyGalleryAccess` (`src/app/share/[slug]/actions.ts:644-735`: bcrypt check, rate limit with
  `GalleryAccessAttempt`, `grantGalleryAccess` sets a 24 h cookie). `SharedLink` (`prisma/schema.prisma:269`) keeps
  `passwordHash` / `pin` (bcrypt), `expiresAt`; it has no `updatedAt`.
- Search today: `searchFaceInGallery(slug, selfieFiles)` (`actions.ts:400-596`). Steps 1-4 (`:418-448`) check the
  share cookie, the link (exists, owner not suspended, not expired, `faceSearchEnabled`), `faceIndexingEnabled` and
  that clusters exist. Then one `FaceSearchSession` row per frame (`:457-464`), upload (`:466-473`), visible
  `FaceRecord`s outside hidden groups (`:478-489`), POST `/search` (`:510-530`), results on the first row
  (`:541-595`). Threshold 0.6 (`:380`).
- Face service `/search` (`services/face-service/main.py:507-548`): downloads each selfie key,
  `_detect_query_face` (`:482`), same-person guard `consistent_queries` (`utils/similarity.py:102`),
  `_match_embeddings` (`:487`) on the kept `(Q,512)` array: that array is "the matching data from the accepted
  angles". API key is checked by middleware (`main.py:275`) for every route.
- Modal: `src/app/share/[slug]/FindMyPhotosModal.tsx`, steps `capture | scan | preview | searching | results |
  no-face`; `files` stays in state until `handleTryAgain` (`:143`). `FaceScan` (`./FaceScan.tsx`, props
  `onDone(files) | onCancel | onUnavailable`) is reusable.
- Why a separate `Customer` table and not a NextAuth role: NextAuth (`src/lib/auth.ts`, `src/proxy.ts`) is the
  photographer login; every signed-in `User` is sent to `/dashboard` and carries studio, plan and storage. A
  customer in `User` would need guards in proxy, dashboard, studio and billing code. Own table + own signed cookie
  keeps photographer auth untouched. Pattern to copy: `src/lib/share-token.ts` (HMAC, `timingSafeEqual`).
- Secrets at rest: `encrypt`/`decrypt` in `src/lib/encryption.ts:19,42` (ENCRYPTION_KEY). Embeddings are biometric
  data, stored encrypted.
- Selfie photos: unchanged. Saving a face sends the frames to the face service inline (base64) and stores only
  embeddings, so no new selfie copy lands in storage; search selfies keep their 24 h deletion
  (`src/app/api/cron/cleanup-face-sessions/route.ts`).
- i18n: `Translations = typeof en`; new keys in `en.ts`, `gu.ts`, `ja.ts` (`src/lib/i18n/locales/`). Server:
  `getServerT()`; client: `useT()`.

## Files
- `prisma/schema.prisma` - models `Customer`, `CustomerFaceProfile`, `CustomerEventAccess`; back-relation on
  `SharedLink` only (`customerAccess CustomerEventAccess[]`).
- `prisma/migrations/20270101000000_customer_accounts/migration.sql` - new, CREATE only.
- `services/face-service/main.py` - new `/embed-query`; `/search` also accepts `query_embeddings`.
- `src/lib/customer-session.ts` - new: sign/verify token, `currentCustomer()`, cookie set/clear.
- `src/lib/customer-access.ts` - new, server-only: `rememberEventAccess`, `remembered(customerId, link)`.
- `scripts/check-customer-session.ts` - new assert self-check (run with `npx tsx`).
- `src/app/account/actions.ts` - new `"use server"`: register, sign in, sign out, status, save/delete face, delete
  account.
- `src/app/account/page.tsx` + `src/app/account/AccountClient.tsx` - new account page (my events, saved face,
  account).
- `src/app/api/account-open/[slug]/route.ts` - new: reopen a remembered gallery (sets the share cookie).
- `src/components/CustomerAuthForm.tsx` - new client form (sign in / create account).
- `src/app/share/[slug]/page.tsx` - remember access for a signed-in customer; redirect to `account-open` when the
  customer has remembered access but no cookie; a small "Sign in / Your account" link.
- `src/app/share/[slug]/actions.ts` - split `searchFaceInGallery` into two helpers, add `searchWithSavedFace(slug)`;
  `verifyGalleryAccess` records access for a signed-in customer.
- `src/app/share/[slug]/FindMyPhotosModal.tsx` - "Use my saved face", "Save my face for next time", save steps.
- `src/app/api/cron/cleanup-face-sessions/route.ts` - also delete face profiles unused for 12 months.
- `src/lib/i18n/locales/en.ts`, `gu.ts`, `ja.ts` - new `customerAccount` block.

## Steps
1. **Schema + migration** (`npx prisma migrate dev --name customer_accounts` in the dev container, rename the folder
   to `20270101000000_customer_accounts` if needed, check the SQL is CREATE only):
   ```prisma
   model Customer {
     id           String                @id @default(cuid())
     email        String                @unique   // trimmed + lowercase
     passwordHash String
     createdAt    DateTime              @default(now())
     updatedAt    DateTime              @updatedAt
     faceProfile  CustomerFaceProfile?
     eventAccess  CustomerEventAccess[]
   }
   model CustomerFaceProfile {
     id         String   @id @default(cuid())
     customerId String   @unique
     customer   Customer @relation(fields: [customerId], references: [id], onDelete: Cascade)
     embeddings String   // encrypt(JSON number[][]): ArcFace vectors of the accepted angles, no photos
     angleCount Int
     consentAt  DateTime
     lastUsedAt DateTime @default(now())
     createdAt  DateTime @default(now())
     updatedAt  DateTime @updatedAt
     @@index([lastUsedAt])
   }
   model CustomerEventAccess {
     id             String     @id @default(cuid())
     customerId     String
     customer       Customer   @relation(fields: [customerId], references: [id], onDelete: Cascade)
     sharedLinkId   String
     sharedLink     SharedLink @relation(fields: [sharedLinkId], references: [id], onDelete: Cascade)
     credentialHash String?    // link's pin/passwordHash when access was granted; null for NONE links
     firstVisitedAt DateTime   @default(now())
     lastVisitedAt  DateTime   @default(now())
     @@unique([customerId, sharedLinkId])
     @@index([customerId, lastVisitedAt])
   }
   ```
   A customer `email` may also exist in `User`: separate account types, no link between them.
2. **Face service** (`main.py`):
   - Pull the per-frame loop of `/search` into `async def _query_embeddings(raws: list[bytes], face_app) -> np.ndarray | None`
     (detect each frame, drop no-face frames, `consistent_queries`; `None` when no face).
   - `/search`: `selfie_s3_bucket: str = ""`, add `query_embeddings: list[list[float]] = []`. When given: 1 to 5
     vectors, each length 512 and finite, else 400; skip download/detect and match them directly. Otherwise today's
     key path. Old callers get identical results.
   - New `POST /embed-query`: body `{ images_b64: list[str] }`, 1 to 5, each decoded <= 10 MiB, bad base64 -> 400.
     Returns `{ query_face_detected: bool, embeddings: list[list[float]], query_faces_used: int }`.
3. **`src/lib/customer-session.ts`** (server-only):
   - Token `customerId|exp|hmac`, HMAC-SHA256 with key `${NEXTAUTH_SECRET}|customer-session` (a share token can never
     verify as a customer token), 30-day expiry, `timingSafeEqual`. `signCustomerToken(id)`,
     `verifyCustomerToken(token) -> id | null`.
   - Cookie `customer_session`: httpOnly, `secure` in production, `sameSite: "lax"`, `path: "/"`, 30 days.
     `setCustomerCookie(id)`, `clearCustomerCookie()` (both for server actions / route handlers).
   - `currentCustomer()`: verify the cookie, load the `Customer` row; deleted -> `null`. Every customer action, the
     saved-face search and `account-open` call it; never trust an id from the client.
   - `scripts/check-customer-session.ts`: a fresh token verifies; tampered id or signature fails; expired fails;
     `signShareToken("x")` does not verify as a customer token.
4. **`src/lib/customer-access.ts`**:
   - `linkCredential(link)` = `link.accessType === "PIN" ? link.pin : link.accessType === "PASSWORD" ? link.passwordHash : null`.
   - `rememberEventAccess(customerId, link)`: upsert on `(customerId, sharedLinkId)`, set `credentialHash =
     linkCredential(link)` and `lastVisitedAt = now`.
   - `remembered(customerId, link)`: true only when a row exists, `row.credentialHash === linkCredential(link)`
     (photographer changed the PIN/password or the access type -> false, the customer types it again), link not
     expired and owner not suspended.
5. **Remember and reopen**:
   - `verifyGalleryAccess`: after a successful grant, if `currentCustomer()` exists, `rememberEventAccess`.
   - `share/[slug]/page.tsx`: when `hasAccess` and a customer is signed in, `rememberEventAccess` (covers NONE links
     and customers who sign in while already in a gallery). When **not** `hasAccess`, a customer is signed in and
     `remembered(...)` is true: `redirect("/api/account-open/" + slug)` before the NONE/PIN/PASSWORD branches.
   - `api/account-open/[slug]/route.ts` (GET): `currentCustomer()` + load link + `remembered(...)`; all true -> set
     the `share_{slug}` cookie exactly like `share-grant` (24 h), update `lastVisitedAt`, redirect to the gallery;
     otherwise redirect to `/share/{slug}` without a cookie (the form shows). No loop: the page redirects here only
     when `remembered` is true, and this route sets the cookie in that case.
   - Header link on the share page: "Sign in" (signed out) or "Your account" -> `/account`. Keep it small, next to
     existing header controls; use theme vars.
6. **`src/app/account/actions.ts`** (`"use server"`, plain-English errors like the share actions):
   - `customerRegister(email, password, slug?)`: trim+lowercase, basic `@` check, password >= 8 (as
     `src/app/(auth)/register/actions.ts`), bcrypt 12, duplicate email -> error, `setCustomerCookie`. When `slug` is
     given and its share cookie verifies, `rememberEventAccess` for that link.
   - `customerSignIn(email, password, slug?)`: rate limit like `verifyGalleryAccess`, reusing `GalleryAccessAttempt`
     with `slug = "customer:" + email` (5 per email+IP per 15 min, 50 per email); same error for unknown email and
     wrong password; success clears that email+IP's attempts, sets the cookie (replacing any other customer's) and
     remembers `slug` as in register.
   - `customerSignOut()`: `clearCustomerCookie()`.
   - `getFaceStatus()`: `{ signedIn: false } | { signedIn: true, email, profile: null | { savedAt, angleCount } }`.
     Never returns embeddings.
   - `saveFaceProfile(files: File[], consent: boolean)`: customer required; `consent !== true` -> error; validate
     files exactly like `searchFaceInGallery` (`actions.ts:407-414`); POST `/embed-query` with base64 frames; no face
     -> `{ error: "NO_FACE_DETECTED" }`; else upsert by `customerId` with `encrypt(JSON.stringify(embeddings))`,
     `angleCount = query_faces_used`, `consentAt = lastUsedAt = now`. Replace = the same upsert.
   - `deleteFaceProfile()`: `deleteMany({ where: { customerId } })`.
   - `deleteAccount(password)`: re-check the password, `customer.delete` (profile and event access cascade), clear the
     cookie.
7. **`src/app/share/[slug]/actions.ts`** (saved-face search):
   - Move steps 1-4 of `searchFaceInGallery` into `async function faceSearchLink(slug)` -> `{ link, eventId } |
     { error }`, and steps 7-10 into `async function matchInGallery(link, eventId, sessionId, query)`, `query` merged
     into the `/search` body. `searchFaceInGallery` keeps its exact behaviour with
     `{ selfie_s3_keys: keys, selfie_s3_bucket: SELFIE_BUCKET }`. Helpers not exported.
   - New `searchWithSavedFace(slug)`: `faceSearchLink(slug)` first (share cookie and face search on are still
     required), then `currentCustomer()` and its profile (none -> `{ error: "NO_SAVED_FACE" }`), one
     `FaceSearchSession` row with `selfieS3Key: null`, status `SEARCHING`, then
     `matchInGallery({ query_embeddings: JSON.parse(decrypt(profile.embeddings)) })`; on success set `lastUsedAt`.
     Same return shape as `searchFaceInGallery`.
8. **`src/components/CustomerAuthForm.tsx`** (client): email + password, toggle "Sign in" / "Create account", optional
   `slug` prop passed to the actions, errors shown, `onSignedIn()` callback. No navigation (the modal keeps the
   scanned frames). `autoComplete` `email` / `current-password` / `new-password`; labels tied to inputs.
9. **`FindMyPhotosModal.tsx`**:
   - On mount `getFaceStatus()`; keep it in state (fetched per open, never cached across accounts).
   - Capture step: if a profile exists, **Use my saved face** first (no camera, no checkbox; one line "Uses the face
     you saved. Manage it in your account" linking `/account`) -> `searching` -> `searchWithSavedFace(slug)` -> the
     existing results / no-face / error handling. Scan and upload stay below, unchanged.
   - Track `source: "scan" | "upload" | "saved"`. On results, only when `source === "scan"`: secondary button **Save my
     face for next time** (or **Replace my saved face**); ignoring it is "skip".
   - New step `save`: signed out -> `CustomerAuthForm` with `slug`; signed in -> consent panel: what is saved
     (face-matching data from your scan angles, not your photos), how long (until you delete it; removed after 12
     months without use), how to delete (your account page, or delete the account), its **own** unticked checkbox,
     **Save** -> `saveFaceProfile(files, true)` -> "Saved" with the account link. Errors stay on the step.
10. **`/account`** (`page.tsx` server: `getServerT()`, `metadata.robots = { index: false }`; client part), plain styling
    like `src/app/(auth)/`, not in `PUBLIC_PATHS`:
    - Signed out: `CustomerAuthForm`, then `router.refresh()`.
    - **My events**: the customer's `CustomerEventAccess` rows, newest `lastVisitedAt` first, only links not expired
      and owners not suspended: event name, studio name, event date, last visited; each opens `/share/{slug}` (the
      page redirects through `account-open` when remembered, else asks for the PIN). Empty state: "Galleries you open
      while signed in appear here."
    - **Saved face**: saved date + angle count, or "No saved face"; **Replace with a new scan** (`FaceScan` from
      `@/app/share/[slug]/FaceScan`, then the consent checkbox, then `saveFaceProfile`); **Delete saved face**
      (confirm).
    - **Account**: email, **Sign out**, **Delete account** (password + confirm).
11. **Cron** `cleanup-face-sessions`: right after the auth check add
    `db.customerFaceProfile.deleteMany({ where: { lastUsedAt: { lt: new Date(Date.now() - 365 * 864e5) } } })` and
    include `profilesDeleted` in both JSON responses.
12. **i18n** `customerAccount` block in all three locales (gu/ja translated, short, no English left; server error
    strings stay English like `actions.ts`): `signInLink`, `accountLink`, `useSaved`, `useSavedHint`, `saveOffer`,
    `replaceOffer`, `consentTitle`, `consentWhat`, `consentHowLong`, `consentDelete`, `consentCheckbox`, `saveButton`,
    `saved`, `signIn`, `createAccount`, `email`, `password`, `switchToSignIn`, `switchToCreate`, `accountTitle`,
    `myEvents`, `myEventsEmpty`, `lastVisited: (date: string) => string`, `faceTitle`,
    `profileSaved: (date: string, angles: number) => string`, `noProfile`, `replaceScan`, `deleteProfile`,
    `deleteProfileConfirm`, `signOut`, `deleteAccount`, `deleteAccountConfirm`, `signedInAs: (email: string) => string`.

## Do not touch
- NextAuth (`src/lib/auth.ts`, `src/proxy.ts`, `src/types/next-auth.d.ts`), `User`, photographer login/register.
- `FaceSearchSession` schema, the 24 h selfie deletion, `FACE_SIMILARITY_THRESHOLD`, `/index`, `/cluster`,
  `consistent_queries`, `FaceScan.tsx` (reuse only), `FacePrivacyNotice`, the PIN/password rate limits.
- `next.config.ts`, `Dockerfile`, `docker-compose*.yml`; do not restart any `photohouse-*` container.
- Payments, prod data, `.env*`, secrets, DNS, AWS/R2, the tunnel.

## Checks
- `npx tsc --noEmit` clean · `npm run lint` not above 51 · build has `Route (app)` and lists `/account` and
  `/api/account-open/[slug]`.
- `migration.sql` only creates the three tables, their indexes and foreign keys:
  `grep -Ei "drop|delete|update |alter table \"(User|SharedLink|FaceSearchSession)\" (drop|alter)"` returns nothing.
- `npx tsx scripts/check-customer-session.ts` passes.
- Python: `python3 -m py_compile services/face-service/main.py`, and the similarity test in a throwaway container
  (command in task 16 Checks).
- No decrypted embeddings reach the client: `getFaceStatus` returns only date and count.
- Manual (dev stack on :3000 if up; one PIN link with face search on, one NONE link):
  1. Signed out: PIN link, scan, search, results exactly as today; "Save my face" is optional.
  2. Create account A from the modal, consent, save. DB: one `CustomerFaceProfile` with ciphertext, one
     `CustomerEventAccess` for the PIN link; no new object under `selfies/` from the save.
  3. Open the NONE link while signed in -> second row. `/account` lists both, newest first.
  4. Second browser, sign in as A: `/account` lists both; opening the PIN link goes straight to the gallery (no PIN);
     **Use my saved face** returns matches without the camera.
  5. Photographer changes that link's PIN -> A is asked for the new PIN once, then remembered again. Expired link ->
     not listed and not opened.
  6. Sign out -> `/account` shows sign-in; the PIN link asks for the PIN (once the 24 h cookie is gone / in a fresh
     browser); no "Use my saved face". Sign in as B: no events of A, no saved face; `searchWithSavedFace` uses only
     B's profile.
  7. `/account`: replace scan updates `updatedAt`; delete saved face removes the row at once; delete account removes
     `Customer`, profile and access rows and clears the cookie.
  8. 6 wrong passwords for one email -> locked message. All screens in en, gu, ja.
- Release (DevOps): migration (new tables only) and both images (app and face service). After deploy: a signed-out
  scan still works; sign-in, My events reopen and "Use my saved face" work on a real link.

## Done when
- A customer can create an account or sign in from a gallery or `/account`; galleries they open while signed in are
  listed on `/account` on every device and reopen without the PIN while the link and its PIN are unchanged.
- After a scan they can save their face (separate consent) and later use **Use my saved face** in any gallery they
  can open, without the camera.
- Signed-out visitors keep today's flow; signing in is never required.
- Replace, delete face and delete account work; deletion removes the rows at once.
- Signing out or switching accounts never shows the previous customer's events or face.
- Stored face data is encrypted embeddings only; selfie photos still go after 24 h.

## Bhavin decides (defaults used above)
- "All shared events" = galleries the customer opened **while signed in** (default). We have no record of which
  customer a photographer shared a link with (no customer email on links), so earlier visits before they had an
  account cannot be listed. Alternative (bigger, own card): photographers add customer emails to a link.
- Remembered galleries reopen **without the PIN** until the photographer changes the PIN/password or the link
  expires (default). Alternative: list them but always ask for the PIN.
- Face profile retention: removed after **12 months without use** (default). Alternative: no time limit.
- Customer sign-up ignores the "signups enabled" platform setting (photographers only). Default: ignore.
- No "forgot password" in this card (needs an email flow). Default: follow-up card.

## Risks
- Remembered access means a signed-in device opens PIN galleries without the PIN: someone with the customer's
  password sees their galleries. Changing the PIN revokes it for everyone.
- Biometric data: encrypted with ENCRYPTION_KEY; rotating that key makes saved profiles unreadable (customers
  re-save). Release-script DB backups keep deleted rows until the backup is removed.
- A customer cookie stays valid 30 days on a device; sign-out clears that device only.
- Bigger card than most (about 12 files + face service). Organise commits by part: schema, face service, session and
  access, account page, modal, i18n.
