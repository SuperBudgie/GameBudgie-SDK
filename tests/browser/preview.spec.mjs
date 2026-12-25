import { test, expect } from "@playwright/test";

test("preview waits for Play, localizes copy and falls back to the cover", async ({ page }) => {
  await page.route("**/game/cover.svg", (route) =>
    route.fulfill({
      contentType: "image/svg+xml",
      body: '<svg xmlns="http://www.w3.org/2000/svg" width="160" height="90"><rect width="160" height="90" fill="teal"/></svg>',
    }),
  );
  await page.route("**/game/clip.webm", (route) => route.fulfill({ status: 404 }));
  await page.goto("http://127.0.0.1:4173/game/index.html");
  await page.evaluate(async () => {
    const { createPlayer } = await import("./_sdk/player.js");
    const root = document.createElement("div");
    root.style.height = "100dvh";
    document.body.replaceChildren(root);
    const manifest = await (await fetch("./game.json")).json();
    window.starts = 0;
    window.player = createPlayer({
      root,
      manifest: { ...manifest, cover: "cover.svg", video: "clip.webm" },
      trustedLocal: true,
      gameBase: new URL("./", location.href),
      onClose() {},
    });
    window.player.addEventListener("gameplaystart", () => window.starts++);
    await new Promise((resolve) => window.player.addEventListener("ready", resolve, { once: true }));
  });
  const preview = page.locator(".preview");
  await expect(preview.locator("img")).toHaveJSProperty("naturalWidth", 160);
  await expect(preview.locator("video")).toHaveCSS("opacity", "0");
  expect(await page.evaluate(() => window.starts)).toBe(0);
  await page.evaluate(() => window.player.setLocale("es"));
  await expect(preview.getByRole("heading")).toHaveText("Recolector de estrellas");
  await expect(preview.locator("p")).toContainText("Recoge estrellas");
  await preview.getByRole("button", { name: "Jugar" }).click();
  await expect(preview).toHaveCount(0);
  await expect.poll(() => page.evaluate(() => window.starts)).toBe(1);
  await expect(page.locator("iframe")).toHaveJSProperty("inert", false);
});
