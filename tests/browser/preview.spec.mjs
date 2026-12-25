import { test, expect } from "@playwright/test";

async function openPreview(page, clip, missingCover = false) {
  if (!missingCover)
    await page.route("**/game/cover.svg", (route) =>
      route.fulfill({
        contentType: "image/svg+xml",
        body: '<svg xmlns="http://www.w3.org/2000/svg" width="160" height="90"><rect width="160" height="90" fill="teal"/></svg>',
      }),
    );
  await page.route("**/game/clip.webm", (route) => route.fulfill(clip ?? { status: 404 }));
  await page.goto("http://127.0.0.1:4173/game/index.html");
  await page.evaluate(async () => {
    const { createPlayer } = await import("./_sdk/player.js");
    const root = document.createElement("div");
    root.style.height = "100dvh";
    document.body.replaceChildren(root);
    const manifest = await (await fetch("./game.json")).json();
    window.results = 0;
    window.starts = 0;
    window.player = createPlayer({
      root,
      manifest: { ...manifest, cover: "cover.svg", video: "clip.webm" },
      trustedLocal: true,
      gameBase: new URL("./", location.href),
      onClose() {},
    });
    window.player.addEventListener("result", () => window.results++);
    window.player.addEventListener("gameplaystart", () => window.starts++);
    await new Promise((resolve) => window.player.addEventListener("ready", resolve, { once: true }));
  });
}

test("preview waits for Play, localizes copy and falls back to the cover", async ({ page }) => {
  await openPreview(page);
  const preview = page.locator(".preview");
  await page.locator("iframe").evaluate((frame) => {
    const session = new URL(frame.src).searchParams.get("gbSession");
    for (const data of [
      { type: "gameplay-start" },
      { type: "result", payload: { outcome: "win", score: 10 } },
    ]) {
      window.dispatchEvent(
        new MessageEvent("message", {
          source: frame.contentWindow,
          origin: location.origin,
          data: { version: 1, session, ...data },
        }),
      );
    }
  });
  expect(await page.evaluate(() => [window.player.playing, window.results])).toEqual([false, 0]);
  const video = preview.locator("video");
  await expect.poll(() => video.evaluate((clip) => clip.error !== null)).toBe(true);
  await expect(video).toHaveCSS("opacity", "0");
  // WebKit can report the rendered SVG width instead of the fixture's intrinsic width.
  const cover = preview.locator("img");
  await cover.evaluate((image) => image.decode());
  await expect(cover).toBeVisible();
  expect(await page.evaluate(() => window.starts)).toBe(0);
  await page.evaluate(() => window.player.setLocale("es"));
  await expect(preview.getByRole("heading")).toHaveText("Recolector de estrellas");
  await expect(preview.locator("p")).toContainText("Recoge estrellas");
  await preview.getByRole("button", { name: "Jugar" }).click();
  await expect(preview).toHaveCount(0);
  await expect.poll(() => page.evaluate(() => window.starts)).toBe(1);
  await expect(page.locator("iframe")).toHaveJSProperty("inert", false);
});

test("portrait clip pauses and resumes independently of gameplay", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 640 });
  await page.emulateMedia({ reducedMotion: "no-preference" });
  // One second of solid blue, 16x16 VP8 WebM, generated with ffmpeg.
  const body = Buffer.from(
    "GkXfo59ChoEBQveBAULygQRC84EIQoKEd2VibUKHgQJChYECGFOAZwEAAAAAAAIWEU2bdLpNu4tTq4QVSalmU6yBoU27i1OrhBZUrmtTrIHWTbuMU6uEElTDZ1OsggEjTbuMU6uEHFO7a1OsggIA7AEAAAAAAABZAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAVSalmsCrXsYMPQkBNgIxMYXZmNjEuNy4xMDNXQYxMYXZmNjEuNy4xMDNEiYhAj0AAAAAAABZUrmvIrgEAAAAAAAA/14EBc8WIrLB6uB935LGcgQAitZyDdW5kiIEAhoVWX1ZQOIOBASPjg4QdzWUA4JCwgRC6gRCagQJVsIRVuYEBElTDZ/tzc59jwIBnyJlFo4dFTkNPREVSRIeMTGF2ZjYxLjcuMTAzc3PWY8CLY8WIrLB6uB935LFnyKFFo4dFTkNPREVSRIeUTGF2YzYxLjE5LjEwMSBsaWJ2cHhnyKFFo4hEVVJBVElPTkSHkzAwOjAwOjAxLjAwMDAwMDAwMAAfQ7Z12OeBAKO8gQAAgLACAJ0BKhAAEAAARwiFhYiFhIgCAgJ1qgP4Agz9KAD+/00S//xYV/FhX8WFf/FhX/z8zu3F/OYAo5WBAfQAsQEABRCsABgAGFgv9AAIAAAcU7trkbuPs4EAt4r3gQHxggGj8IED",
    "base64",
  );
  await openPreview(page, { body, contentType: "video/webm" });
  const video = page.locator(".preview video");
  await page.getByRole("button", { name: "Pause preview" }).click();
  await expect(video).toHaveJSProperty("paused", true);
  expect((await video.boundingBox()).height).toBeGreaterThan(320);
  await page.getByRole("button", { name: "Resume preview" }).click();
  await expect(video).toHaveJSProperty("paused", false);
  expect(await page.evaluate(() => window.starts)).toBe(0);
});

test("missing media leaves a playable branded fallback", async ({ page }) => {
  await page.route("**/game/cover.svg", (route) => route.fulfill({ status: 404 }));
  await openPreview(page, undefined, true);
  const media = page.locator(".preview-media");
  await expect(media.locator("img")).toHaveCount(0);
  await expect(media).toHaveCSS("background-image", /url\\?\(/);
  await media.getByRole("button", { name: "Play game" }).click();
  await expect.poll(() => page.evaluate(() => window.starts)).toBe(1);
});
