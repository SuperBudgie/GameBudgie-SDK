import { test, expect } from "@playwright/test";

test("menu keeps audio and lifecycle separate from the persistent share action", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 640 });
  await page.goto("http://127.0.0.1:4173/game/index.html");
  await page.evaluate(async () => {
    const { createPlayer } = await import("./_sdk/player.js");
    const root = document.createElement("section");
    root.style.height = "100vh";
    document.body.replaceChildren(root);
    window.player = createPlayer({
      root,
      gameBase: new URL("./", location.href),
      trustedLocal: true,
      manifest: await (await fetch("./game.json")).json(),
      onClose: () => {
        window.closedPlayer = true;
      },
    });
  });
  const button = (name) => page.getByRole("button", { name, exact: true });
  await expect(button("Menu")).toBeEnabled();
  await expect(button("Restart")).toBeHidden();
  await button("Menu").click();
  await expect(page.getByText("Game paused", { exact: true })).toBeVisible();
  await expect(page.locator(".status strong")).toHaveText("Star Collector");
  expect(await page.locator(".status").evaluate((el) => getComputedStyle(el).backgroundColor)).toContain(
    "rgba",
  );
  const audio = await button("Mute").boundingBox();
  expect((await button("Restart").boundingBox()).y).toBeGreaterThan(audio.y + audio.height);
  await expect(button("Share")).toBeInViewport();
  await expect(button("Restart")).toBeInViewport();
  await page.evaluate(() => {
    Object.defineProperty(navigator, "share", { value: undefined });
    Object.defineProperty(navigator, "clipboard", { value: { writeText: async () => {} } });
    window.player.setLocale("es");
  });
  await button("Compartir").click();
  await expect(button("Continuar")).toBeHidden();
  await expect(button("Compartir")).toBeVisible();
  await expect(page.getByRole("status").filter({ hasText: "Enlace copiado" })).toBeInViewport();
  await page.evaluate(() => window.player.setLocale("en"));
  await button("Menu").click();
  await page.setViewportSize({ width: 740, height: 360 });
  await expect(button("Resume")).toBeInViewport();
  await page.locator(".stage").click({ position: { x: 10, y: 20 } });
  await expect.poll(() => page.evaluate(() => window.player.playing)).toBe(true);
  await expect(button("Restart")).toBeHidden();
  await page.setViewportSize({ width: 1100, height: 680 });
  await button("Menu").click();
  await expect(button("Restart")).toBeInViewport();
  await expect(page.locator(".brand")).toHaveText("GameBudgie");
  await button("Close").click();
  expect(await page.evaluate(() => window.closedPlayer)).toBe(true);
});

for (const movement of ["dpad", "joystick"]) {
  test(
    "manifest " + movement + " sends press, movement and release through the game session",
    async ({ page }, info) => {
      await page.route("**/game/game.json", async (route) => {
        const response = await route.fetch();
        const manifest = await response.json();
        manifest.input.movement = movement;
        await route.fulfill({ response, json: manifest });
      });
      await page.route("**/game/src/game.js", (route) =>
        route.fulfill({
          contentType: "text/javascript",
          body: `import {createGame} from "../_sdk/index.js";
 const manifest=await (await fetch("./game.json")).json();
 window.game=await createGame({manifest,onLoad(){},onPlay(){},onPause(){},onDispose(){}});
 `,
        }),
      );
      await page.goto("http://127.0.0.1:4173/");
      await expect(page.locator(".menu")).toBeEnabled();
      const frame = page.frameLocator("iframe");
      const mobile = info.project.name === "mobile-chromium";
      const pad = page.locator(".controller");
      if (mobile) await expect(pad).toBeHidden();
      const control = mobile ? frame.locator(".move") : pad.locator("." + movement);
      await expect(control).toBeVisible();
      if (mobile) await expect(frame.locator(".move.dpad")).toHaveCount(movement === "dpad" ? 1 : 0);
      const read = () => frame.locator("body").evaluate(() => window.game.input.readFrame());
      await control.scrollIntoViewIfNeeded();
      const rect = await control.boundingBox();
      await page.mouse.move(rect.x + rect.width * 0.85, rect.y + rect.height * 0.65);
      await page.mouse.down();
      await expect.poll(async () => (await read()).movement.x).toBeGreaterThan(0.7);
      const { y } = (await read()).movement;
      if (movement === "dpad") expect(y).toBe(0);
      else expect(y).toBeGreaterThan(0);
      await page.mouse.up();
      await expect.poll(async () => (await read()).movement).toEqual({ x: 0, y: 0 });
      const boost = mobile
        ? frame.locator("[data-action=action1]")
        : pad.getByRole("button", { name: "Boost" });
      await boost.hover();
      await page.mouse.down();
      await expect.poll(async () => (await read()).actions.action1.held).toBe(true);
      await page.mouse.up();
      await expect.poll(async () => (await read()).actions.action1.held).toBe(false);
    },
  );
}

test("a DOM scene grows and shrinks without a nested page scrollbar", async ({ page }) => {
  await page.route("**/game/src/game.js", (route) =>
    route.fulfill({
      contentType: "text/javascript",
      body: `
      import { createGame } from "../_sdk/index.js";
      document.body.style.margin = "0";
      document.body.innerHTML = '<main id="game" style="height:auto"><div id="scene" style="height:1600px"></div></main>';
      await createGame({
        manifest: await (await fetch("./game.json")).json(),
        onLoad() {}, onPlay() {}, onPause() {}, onDispose() {}
      });
    `,
    }),
  );
  await page.goto("http://127.0.0.1:4173/");
  const frame = page.locator("iframe");
  const scene = page.frameLocator("iframe").locator("#scene");
  await expect(frame).toHaveCSS("height", "1600px");
  await scene.evaluate((el) => (el.style.height = "1200px"));
  await expect(frame).toHaveCSS("height", "1200px");
  await expect.poll(() => scene.evaluate(() => document.documentElement.scrollHeight)).toBe(1200);
});
