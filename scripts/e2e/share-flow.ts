/**
 * End-to-end test of the main customer path, in a real browser against a running app:
 *
 *   photographer signs in → creates an event → uploads 2 photos (multipart to storage)
 *   → thumbnails appear → creates a public share link with downloads on
 *   → a logged-out visitor sees only thumbs/ and previews/, never an original
 *   → the downloaded photo is byte-for-byte the uploaded original
 *   → no share cookie gives 401, an unknown photo id gives 404
 *
 * Run it against the dev stack only (it creates an event every time). See README.md next to this file.
 *   E2E_EMAIL=… E2E_PASSWORD=… npm run e2e
 */
import { chromium, type Page } from "playwright";
import sharp from "sharp";
import fs from "fs";
import os from "os";
import path from "path";

const BASE = (process.env.E2E_BASE_URL ?? "http://localhost:3000").replace(/\/$/, "");
const EMAIL = process.env.E2E_EMAIL;
const PASSWORD = process.env.E2E_PASSWORD;
const OUT = process.env.E2E_OUT ?? fs.mkdtempSync(path.join(os.tmpdir(), "photohouse-e2e-"));

if (!EMAIL || !PASSWORD) {
  console.error("Set E2E_EMAIL and E2E_PASSWORD (a photographer account on the target app).");
  process.exit(2);
}
// Every run creates an event and uploads photos: refuse anything but a local app unless asked.
if (!/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(BASE) && process.env.E2E_ALLOW_REMOTE !== "1") {
  console.error(`Refusing to run against ${BASE}: set E2E_ALLOW_REMOTE=1 if you really mean it.`);
  process.exit(2);
}

const results: { name: string; ok: boolean; detail?: string }[] = [];
function check(name: string, ok: boolean, detail?: string) {
  results.push({ name, ok, detail });
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? `  (${detail})` : ""}`);
}

/** Storage links are presigned; a storage object is an original unless it sits under thumbs/ or previews/. */
function storageImages(srcs: string[]) {
  const signed = srcs.filter((s) => /[?&]X-Amz-Signature=/.test(s));
  const originals = signed.filter((s) => !/\/(thumbs|previews)\//.test(new URL(s).pathname));
  return { signed, originals };
}

async function imageSrcs(page: Page) {
  return page.$$eval("img", (els) =>
    els.map((e) => ({ src: e.currentSrc || e.src, w: e.naturalWidth }))
  );
}

async function makePhotos() {
  const files: string[] = [];
  for (const [i, [a, b]] of [["#3a5f7d", "#d99a4e"], ["#7d3a3a", "#e4b97e"]].entries()) {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="2400" height="1600">
      <defs><linearGradient id="g"><stop offset="0" stop-color="${a}"/><stop offset="1" stop-color="${b}"/></linearGradient></defs>
      <rect width="100%" height="100%" fill="url(#g)"/></svg>`;
    const file = path.join(OUT, `e2e-photo-${i + 1}.jpg`);
    await sharp(Buffer.from(svg)).jpeg({ quality: 85 }).toFile(file);
    files.push(file);
  }
  return files;
}

/** Deletes an event through its settings page, the way a photographer would. */
async function deleteEvent(page: Page, eventUrl: string, name: string) {
  await page.goto(`${eventUrl}/settings?section=danger-zone`, { waitUntil: "networkidle" });
  // Click again if the first click landed before the page was interactive (dev mode hydrates late).
  const dialog = page.getByText("Delete this event?");
  for (let i = 0; i < 5 && !(await dialog.isVisible()); i++) {
    await page.getByRole("button", { name: /^delete event$/i }).first().click();
    await dialog.waitFor({ timeout: 3000 }).catch(() => {});
  }
  // The settings form has its own field with this placeholder; the dialog is portaled to the end of <body>.
  await page.getByPlaceholder(name, { exact: true }).last().fill(name);
  await Promise.all([
    page.waitForURL(/\/dashboard$/, { timeout: 60_000 }),
    page.getByRole("button", { name: /^delete event$/i }).last().click(),
  ]);
}

async function main() {
  console.log(`target ${BASE}, output ${OUT}`);
  const photos = await makePhotos();
  const originals = photos.map((f) => fs.readFileSync(f));
  const browser = await chromium.launch();
  const ph = await browser.newPage({ viewport: { width: 1400, height: 1000 } });
  ph.on("pageerror", (e) => console.log("page error (photographer):", e.message.slice(0, 200)));

  let eventUrl = "";
  const title = `E2E ${new Date().toISOString().slice(0, 19)}`;
  try {
    // ── Photographer ──────────────────────────────────────────────────────────
    await ph.goto(`${BASE}/login`);
    await ph.fill('input[name="email"]', EMAIL!);
    await ph.fill('input[name="password"]', PASSWORD!);
    await Promise.all([ph.waitForURL(/\/dashboard/, { timeout: 60_000 }), ph.click('button[type="submit"]')]);
    check("photographer signs in", true);

    await ph.getByRole("button", { name: /new event/i }).first().click();
    await ph.waitForTimeout(1000);
    if (await ph.getByText(/event limit reached/i).isVisible().catch(() => false)) {
      throw new Error("the account is at its plan's event limit: delete or archive an event first");
    }
    await ph.fill('input[name="name"]', title);
    await ph.getByRole("button", { name: /^create event$/i }).click();
    const card = ph.locator("a", { hasText: title }).first();
    await card.waitFor({ timeout: 30_000 });
    await Promise.all([ph.waitForURL(/\/dashboard\/events\/[^/]+$/, { timeout: 60_000 }), card.click()]);
    eventUrl = ph.url().replace(/\/$/, "");
    check("event created", true, eventUrl.split("/").pop());

    await ph.getByRole("button", { name: /upload photos/i }).first().click();
    await ph.locator('input[type="file"][multiple]').last().setInputFiles(photos);
    const start = ph.getByRole("button", { name: /^(upload|start upload|upload \d+)/i });
    if (await start.count()) await start.first().click().catch(() => {});

    // Wait until both thumbnails are served from storage (processing is asynchronous).
    let thumbs = 0;
    for (let i = 0; i < 30 && thumbs < 2; i++) {
      await ph.waitForTimeout(3000);
      await ph.goto(eventUrl, { waitUntil: "networkidle" });
      thumbs = (await imageSrcs(ph)).filter((x) => x.src.includes("/thumbs/") && x.w > 0).length;
    }
    check("upload: 2 thumbnails load from storage", thumbs >= 2, `${thumbs} found`);

    await ph.goto(eventUrl, { waitUntil: "networkidle" });
    await ph.getByRole("button", { name: /share event/i }).first().click();
    await ph.getByRole("button", { name: /create new link/i }).first().click();
    await ph.getByRole("button", { name: "Public", exact: true }).first().click();
    const downloads = ph.getByLabel(/allow photo downloads/i);
    if (!(await downloads.isChecked())) await downloads.check();
    await ph.getByRole("button", { name: /^save link$/i }).click();
    await ph.waitForTimeout(3000);
    const slug = (await ph.content()).match(/\/share\/([A-Za-z0-9_-]{6,})/)?.[1];
    check("public share link created", Boolean(slug));
    if (!slug) throw new Error("no share link in the share panel");
    const { E2E_OTHER_EMAIL: otherEmail, E2E_OTHER_PASSWORD: otherPassword } = process.env;
    if (otherEmail && otherPassword) {
      const preview = await ph.locator('a[href^="/api/preview/"]').first().getAttribute("href");
      if (!preview) throw new Error("missing preview link");
      const context = await browser.newContext();
      try {
        const other = await context.newPage();
        await other.goto(`${BASE}/login`);
        await other.fill('input[name="email"]', otherEmail);
        await other.fill('input[name="password"]', otherPassword);
        await Promise.all([other.waitForURL(`${BASE}/dashboard`), other.click('button[type="submit"]')]);
        await other.getByRole("button", { name: /new event/i }).first().waitFor();
        const eventPath = new URL(eventUrl).pathname;
        check("other studio cannot list event", await other.locator(`a[href="${eventPath}"]`).count() === 0);
        for (const suffix of ["", "/settings", "/selections"]) {
          const response = await other.goto(eventUrl + suffix);
          // Streamed Next.js pages may send 200 before rendering the 404 boundary.
          const missing = response?.status() === 404 ||
            (response?.status() === 200 && await other.getByRole("heading", { name: "404" }).waitFor({ timeout: 15_000 }).then(() => true, () => false));
          check(`other studio receives 404 on ${eventPath}${suffix}`, missing);
        }
        const result = await context.request.get(BASE + preview, { maxRedirects: 0 });
        check("other studio cannot preview gallery", result.status() === 404);
        check("preview grants no share cookie", !(await context.cookies()).some(c => c.name === `share_${slug}`));
      } finally {
        await context.close();
      }
    } else if (otherEmail || otherPassword) {
      throw new Error("Set both E2E_OTHER_EMAIL and E2E_OTHER_PASSWORD");
    } else {
      console.log("two-studio check skipped");
    }

    const shareUrl = `${BASE}/share/${slug}`;

    // ── Visitor: fresh browser context, never signed in ──────────────────────
    const visitorCtx = await browser.newContext({ viewport: { width: 1400, height: 1000 }, acceptDownloads: true });
    const v = await visitorCtx.newPage();
    v.on("pageerror", (e) => console.log("page error (visitor):", e.message.slice(0, 200)));
    await v.goto(shareUrl, { waitUntil: "networkidle" });
    const welcome = v.getByRole("button", { name: /view your photos/i });
    if (await welcome.count()) await welcome.first().click();
    await v.waitForTimeout(2000);

    const grid = storageImages((await imageSrcs(v)).map((x) => x.src));
    check("gallery shows photos from storage", grid.signed.length >= 2, `${grid.signed.length} images`);
    check("gallery never exposes an original", grid.originals.length === 0);

    await v.locator('[role="button"]:has(img)').first().click();
    await v.waitForTimeout(2500);
    const box = storageImages((await imageSrcs(v)).map((x) => x.src));
    check("lightbox shows a preview", box.signed.some((s) => s.includes("/previews/")));
    check("lightbox never exposes an original", box.originals.length === 0);

    const [request, download] = await Promise.all([
      v.waitForRequest(/\/api\/download\/photo\//, { timeout: 30_000 }),
      v.waitForEvent("download", { timeout: 30_000 }),
      v.getByRole("button", { name: /^download$/i }).first().click(),
    ]);
    const saved = path.join(OUT, `downloaded-${download.suggestedFilename()}`);
    await download.saveAs(saved);
    const got = fs.readFileSync(saved);
    check("download is the uploaded original, byte for byte", originals.some((o) => o.equals(got)), `${got.length} bytes`);

    const photoId = decodeURIComponent(new URL(request.url()).pathname.split("/").pop()!);
    const status = async (page: Page, id: string) =>
      page.evaluate(
        async ([id, slug]) => (await fetch(`/api/download/photo/${encodeURIComponent(id)}?slug=${slug}`)).status,
        [id, slug] as const
      );
    check("unknown photo id is refused (404)", (await status(v, "not-a-real-id")) === 404);

    const stranger = await (await browser.newContext()).newPage();
    await stranger.goto(`${BASE}/login`);
    const s = await status(stranger, photoId);
    check("no share cookie is refused (401)", s === 401, `HTTP ${s}`);

    // Team membership and revocation, with a separate session for the invitee.
    const memberEmail = `e2e-member-${Date.now()}@example.test`;
    const memberPassword = crypto.randomUUID();
    const teamUrl = `${BASE}/dashboard/team`;
    await ph.goto(teamUrl, { waitUntil: "networkidle" });
    await ph.fill('input[name="email"]', memberEmail);
    await ph.getByRole("button", { name: "Create invite link" }).click();
    const invite = await ph.locator("input[readonly]").inputValue();
    const memberContext = await browser.newContext();
    try {
      const member = await memberContext.newPage();
      await member.goto(invite, { waitUntil: "networkidle" });
      await member.fill('input[name="name"]', "Studio member");
      await member.fill('input[name="password"]', memberPassword);
      await member.click('button[type="submit"]');
      await member.waitForURL(`${BASE}/login?registered=true`);
      await member.goto(invite);
      check("used invite is invalid", await member.getByText(/invite link is invalid/i).isVisible());
      await member.goto(`${BASE}/login`, { waitUntil: "networkidle" });
      await member.fill('input[name="email"]', memberEmail);
      await member.fill('input[name="password"]', memberPassword);
      await member.click('button[type="submit"]');
      await member.waitForURL(`${BASE}/dashboard`);
      const response = await member.goto(eventUrl);
      check("member opens owner event", response?.status() === 200 && await member.getByText(title).first().isVisible());
      for (const path of ["billing", "team"]) {
        const denied = await member.goto(`${BASE}/dashboard/${path}`);
        check(`member denied ${path}`, denied?.url() === `${BASE}/dashboard?error=access_denied`);
      }
      await ph.goto(teamUrl, { waitUntil: "networkidle" });
      const row = ph.getByText(memberEmail, { exact: true }).locator("../..");
      await row.getByRole("button", { name: "Remove" }).click();
      await ph.getByRole("dialog").getByRole("button", { name: "Remove" }).click();
      // the confirm dialog repeats the email, so wait until no copy is left
      await ph.getByText(memberEmail, { exact: true }).first().waitFor({ state: "detached" });
      await member.goto(eventUrl);
      check("removed member signed out", new URL(member.url()).pathname === "/login");
    } finally {
      await memberContext.close();
    }
  } catch (e) {
    check("flow completed", false, (e as Error).message.split("\n")[0]);
    await ph.screenshot({ path: path.join(OUT, "failure-photographer.png"), fullPage: true }).catch(() => {});
  } finally {
    // Remove the test event (and its photos) unless asked to keep it for a look.
    if (eventUrl && process.env.E2E_KEEP !== "1") {
      await deleteEvent(ph, eventUrl, title)
        .then(() => console.log("cleanup: test event deleted"))
        .catch((e) => check("cleanup: delete test event", false, (e as Error).message.split("\n")[0]));
    }
    await browser.close();
  }

  const failed = results.filter((r) => !r.ok).length;
  console.log(`\n${results.length - failed}/${results.length} passed`);
  process.exit(failed ? 1 : 0);
}

main();
