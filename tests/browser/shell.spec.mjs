import { test, expect } from "@playwright/test";

test("hosted mobile player keeps tools in the pause sheet and restores them at desktop width", async ({
  page,
}) => {
  await page.setViewportSize({ width: 360, height: 740 });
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
  await expect(button("Share")).toBeInViewport();
  await expect(button("Restart")).toBeInViewport();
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
