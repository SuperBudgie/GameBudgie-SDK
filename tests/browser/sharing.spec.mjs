import { test, expect } from "@playwright/test";

test("finish is advisory and custom sharing requires host confirmation", async ({ page }) => {
  await page.route("**/game/src/game.js", (route) =>
    route.fulfill({
      contentType: "text/javascript",
      body: `
    import { createGame } from "../_sdk/index.js";
    const manifest=await (await fetch("./game.json")).json();
    window.game=await createGame({manifest,onLoad(){},onPlay(){},onPause(){},onDispose(){}});
  `,
    }),
  );
  await page.goto("http://127.0.0.1:4173/game/index.html");
  await page.evaluate(async () => {
    const { createPlayer } = await import("./_sdk/player.js");
    const root = document.createElement("section");
    document.body.replaceChildren(root);
    window.player = createPlayer({
      root,
      manifest: await (await fetch("./game.json")).json(),
      gameBase: new URL("./", location.href),
      trustedLocal: true,
    });
    window.rounds = 0;
    window.player.addEventListener("finish", () => window.rounds++);
    Object.defineProperty(navigator, "canShare", { value: () => true });
    Object.defineProperty(navigator, "share", {
      value: async (data) => {
        window.shared = [data.text, data.url, data.files?.[0].type];
      },
    });
  });
  await expect.poll(() => page.evaluate(() => window.player.playing)).toBe(true);
  const frame = page.frames()[1];
  await frame.evaluate(() => {
    const session = new URLSearchParams(location.search).get("gbSession");
    for (const msg of [{ session, payload: 123 }, { session: "stale" }])
      parent.postMessage({ version: 1, type: "finish", ...msg }, location.origin);
    window.game.finish();
    window.request = window.game.share({
      text: "New best",
      image: new Blob(["sample"], { type: "image/png" }),
    });
  });
  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible();
  expect(await page.evaluate(() => [window.rounds, window.player.playing, !!window.shared])).toEqual([
    1,
    true,
    false,
  ]);
  await dialog.getByText("Share", { exact: true }).click();
  expect(await frame.evaluate(() => window.request)).toBe("shared");
  expect(await page.evaluate(() => window.shared)).toEqual(["New best", page.url(), "image/png"]);
  expect(
    await frame.evaluate(() => window.game.share({ image: new Blob(["bad"], { type: "text/html" }) })),
  ).toBe("failed");
  await frame.evaluate(() => {
    window.request = window.game.share();
  });
  await dialog.getByText("Cancel").click();
  expect(await frame.evaluate(() => window.request)).toBe("cancelled");
  await frame.evaluate(() => window.game.finish());
  await expect.poll(() => page.evaluate(() => window.rounds)).toBe(2);
});
