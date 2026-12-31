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
  await expect(page.locator(".title")).toHaveText("Recolector de estrellas");
  await expect(page.locator(".details p")).toContainText("Recoge estrellas");
  await preview.getByRole("button", { name: "Jugar" }).click();
  await expect(preview).toHaveCount(0);
  await expect.poll(() => page.evaluate(() => window.starts)).toBe(1);
  await expect(page.locator("iframe")).toHaveJSProperty("inert", false);
});

test("dismissing the preview menu from the panel keeps the game paused", async ({ page }, info) => {
  test.skip(info.project.name === "mobile-chromium");
  await openPreview(page);
  await page.locator(".menu").click();
  await page.locator(".legend kbd").last().click();
  await expect(page.locator(".tools")).toBeHidden();
  await expect(page.locator(".preview")).toBeVisible();
  expect(await page.evaluate(() => window.starts)).toBe(0);
});

// Simulate a host that does not grant fullscreen to its embedded player.
async function disableFullscreen(page) {
  await page.evaluate(() => Object.defineProperty(document, "fullscreenEnabled", { value: false }));
}

test("Play requests fullscreen only on touch-first devices and tolerates denial", async ({ page }, info) => {
  await openPreview(page);
  const mobile = info.project.name === "mobile-chromium";
  await page.evaluate(() => {
    window.requests = 0;
    Object.defineProperty(document, "fullscreenEnabled", { value: true });
    Element.prototype.requestFullscreen = async function () {
      window.requests++;
      throw new DOMException("Permission denied", "NotAllowedError");
    };
  });
  const play = page.getByRole("button", { name: "Play game" });
  if (mobile) await play.tap();
  else await play.click();
  await expect.poll(() => page.evaluate(() => window.starts)).toBe(1);
  expect(await page.evaluate(() => window.requests)).toBe(mobile ? 1 : 0);
  await expect(page.locator(".details")).toBeVisible();
});

test("mobile fullscreen exits to the same game and stays windowed on resume", async ({ page }, info) => {
  test.skip(info.project.name !== "mobile-chromium");
  await openPreview(page);
  await page.evaluate(() => {
    window.requests = 0;
    window.outcome = document.fullscreenEnabled ? "pending" : "disabled";
    const request = Element.prototype.requestFullscreen;
    Element.prototype.requestFullscreen = function (...args) {
      window.requests++;
      const result = request.apply(this, args);
      result.then(
        () => (window.outcome = "entered"),
        (error) => (window.outcome = error.name),
      );
      return result;
    };
  });
  await page.getByRole("button", { name: "Play game" }).tap();
  await expect.poll(() => page.evaluate(() => window.starts)).toBe(1);
  await expect.poll(() => page.evaluate(() => window.outcome)).not.toBe("pending");
  const outcome = await page.evaluate(() => window.outcome);
  // Browser policy can reject a real tap even with fullscreenEnabled set.
  if (outcome !== "entered") {
    expect(["disabled", "NotAllowedError", "SecurityError", "TypeError"]).toContain(outcome);
    await expect(page.locator(".details")).toBeVisible();
    return;
  }
  await expect(page.locator(".details")).toBeHidden();
  await page.getByRole("button", { name: "Exit fullscreen" }).tap();
  await expect(page.locator(".details")).toBeVisible();
  await expect(page.locator(".preview")).toHaveCount(0);
  await page.locator(".menu").tap();
  await page.getByRole("button", { name: "Resume", exact: true }).tap();
  await expect.poll(() => page.evaluate(() => window.player.playing)).toBe(true);
  expect(await page.evaluate(() => window.requests)).toBe(1);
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
  await page
    .locator(".clip-toggle")
    .and(page.getByRole("button", { name: "Pause preview" }))
    .click();
  await expect(video).toHaveJSProperty("paused", true);
  expect((await video.boundingBox()).height).toBeGreaterThan(320);
  await page
    .locator(".clip-toggle")
    .and(page.getByRole("button", { name: "Resume preview" }))
    .click();
  await expect(video).toHaveJSProperty("paused", false);
  expect(await page.evaluate(() => window.starts)).toBe(0);
  const menu = page.locator(".menu");
  await menu.click();
  await expect(page.locator(".restart")).toBeHidden();
  await page.locator(".audio button").click();
  await expect(page.locator(".audio input")).toBeDisabled();
  await expect(page.locator(".transport input:not(.seek)").first()).toBeDisabled();
  await page.locator(".audio button").click();
  await page.locator(".audio input").fill("35");
  await expect.poll(() => video.evaluate((clip) => clip.volume)).toBeCloseTo(0.35, 5);
  await menu.click();
  await page.locator(".transport :is(.muted, .sound)").click();
  const muted = await video.evaluate((el) => el.muted);
  await disableFullscreen(page);
  const title = await page.locator(".title").boundingBox();
  await page.getByRole("button", { name: "Play game" }).click();
  expect(await page.locator(".title").boundingBox()).toEqual(title);
  await expect(page.locator(".share")).toBeVisible();
  await expect(page.getByRole("combobox")).toBeVisible();
  await menu.click();
  await expect(page.locator(".audio input")).toHaveValue("35");
  await expect(page.locator(".audio button")).toHaveAttribute("aria-pressed", String(muted));
});

test("missing media leaves a playable branded fallback", async ({ page }) => {
  await page.route("**/game/cover.svg", (route) => route.fulfill({ status: 404 }));
  await openPreview(page, undefined, true);
  const media = page.locator(".preview-media");
  await expect(media.locator("img")).toHaveCount(0);
  await expect(media.locator(".brand")).toHaveText("GameBudgie");
  await media.getByRole("button", { name: "Play game" }).click();
  await expect.poll(() => page.evaluate(() => window.starts)).toBe(1);
});

// Serve the real page so Chromium retains the loopback network context.
// The parser finishes before the deferred module reads the deployment URL.
async function configureGameBase(page, base) {
  await page.addInitScript((value) => {
    if (window !== window.top) return;
    document.addEventListener("readystatechange", () => {
      const root = document.querySelector("#player");
      if (document.readyState === "interactive" && root) {
        root.dataset.gameBase = value;
        root.dataset.home = "/home";
      }
    });
  }, base);
}

test("the exported shell can move the runtime to another origin and close directly from pause", async ({
  page,
}) => {
  const shell = "http://127.0.0.1:4173/";
  const game = "http://127.0.0.1:4175/game/";
  await page.route(shell + "home", (route) => route.fulfill({ contentType: "text/html", body: "Home" }));
  await configureGameBase(page, game);
  await page.route(game + "game.json", async (route) => {
    if (route.request().frame() !== page.mainFrame()) return route.continue();
    const response = await route.fetch();
    await route.fulfill({
      headers: { "Access-Control-Allow-Origin": new URL(shell).origin },
      json: { ...(await response.json()), cover: "cover.svg" },
    });
  });
  await page.route(game + "cover.svg", (route) =>
    route.fulfill({
      contentType: "image/svg+xml",
      body: '<svg xmlns="http://www.w3.org/2000/svg" width="80" height="45"/>',
    }),
  );
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("requestfailed", (request) => errors.push(request.url() + " " + request.failure()?.errorText));
  await page.addInitScript(() => {
    window.events = [];
    window.addEventListener("message", (event) => window.events.push(event.data?.type));
  });
  await page.goto(shell);
  await expect
    .poll(async () => ({ errors, events: await page.evaluate(() => window.events) }))
    .toMatchObject({ errors: [], events: expect.arrayContaining(["ready"]) });
  await expect(page).toHaveTitle("Orbit Match");
  // The original controller shell has no companion assets for this remote game.
  await expect(page.locator(".companion")).toBeDisabled();
  const play = page.getByRole("button", { name: "Play game", exact: true });
  await expect(play).toBeVisible();
  const mask = await play.evaluate((button) => getComputedStyle(button, "::before").maskImage);
  expect(mask).toContain("data:image/svg+xml");
  const artwork = await page
    .locator(".preview-media .brand")
    .evaluate((media) => getComputedStyle(media, "::before").backgroundImage);
  expect(artwork).toContain("data:image/webp");
  await expect(page.locator("iframe")).toHaveAttribute("src", /^http:\/\/127\.0\.0\.1:4175\/game\//);
  await page.evaluate(() =>
    document.querySelector("#player").addEventListener("gameplaystart", () => (window.started = true)),
  );
  await disableFullscreen(page);
  await play.click();
  await expect.poll(() => page.evaluate(() => window.started)).toBe(true);
  await page.getByRole("button", { name: "Menu", exact: true }).click();
  await page.getByRole("button", { name: "Close", exact: true }).click();
  await expect(page).toHaveURL(shell + "home");
});

test("an explicit undefined manifest loads game.json asynchronously", async ({ page }) => {
  await page.goto("http://127.0.0.1:4173/game/index.html");
  const result = await page.evaluate(async () => {
    const { createPlayer } = await import("/_sdk/player.js");
    const root = document.createElement("section");
    document.body.replaceChildren(root);
    document.title = "Waiting for metadata";
    const pending = createPlayer({ root, manifest: undefined, gameBase: "./", trustedLocal: true });
    const player = await pending;
    await player.dispose();
    return { async: pending instanceof Promise, title: document.title };
  });
  expect(result).toEqual({ async: true, title: "Star Collector" });
});

test("malformed game base displays an alert without an unhandled rejection", async ({ page }) => {
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  const url = "http://127.0.0.1:4173/";
  await configureGameBase(page, "https://[");
  await page.goto(url);
  await expect(page.getByRole("alert")).not.toBeEmpty();
  await expect(page.locator("iframe")).toHaveCount(0);
  expect(errors).toEqual([]);
});
