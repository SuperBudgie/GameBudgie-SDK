import { test, expect } from "@playwright/test";

test("hosted mobile player keeps tools in the pause sheet and restores them at desktop width", async ({
  page,
}) => {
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
  await expect(button("Pause")).toBeEnabled();
  await expect(page.getByRole("button")).toHaveCount(2);
  await button("Pause").click();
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
  await button("Continuar").click();
  await expect(button("Compartir")).toBeHidden();
  await expect(page.getByRole("status").filter({ hasText: "Enlace copiado" })).toBeInViewport();
  await page.evaluate(() => window.player.setLocale("en"));
  await button("Pause").click();
  await page.setViewportSize({ width: 740, height: 360 });
  await expect(button("Resume")).toBeInViewport();
  await button("Resume").click();
  await expect(button("Restart")).toBeHidden();
  await page.setViewportSize({ width: 1100, height: 680 });
  await expect(button("Restart")).toBeInViewport();
  await expect(page.locator(".brand")).toHaveText("GameBudgie");
  await button("Close").click();
  expect(await page.evaluate(() => window.closedPlayer)).toBe(true);
});
