import { test, expect } from "@playwright/test";

async function setup(page, allowGameSharing = true) {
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
  await page.evaluate(async (allowGameSharing) => {
    const { createPlayer } = await import("./_sdk/player.js");
    const root = document.createElement("section");
    root.style.height = "100dvh";
    document.body.replaceChildren(root);
    window.player = createPlayer({
      root,
      manifest: await (await fetch("./game.json")).json(),
      gameBase: new URL("./", location.href),
      trustedLocal: true,
      allowGameSharing,
    });
    window.rounds = 0;
    window.player.addEventListener("finish", () => window.rounds++);
    Object.defineProperty(navigator, "canShare", { configurable: true, value: () => true });
    Object.defineProperty(navigator, "share", {
      configurable: true,
      value: async (data) => {
        window.shared = [data.text, data.url, data.files?.[0].type];
      },
    });
  }, allowGameSharing);
  await expect.poll(() => page.evaluate(() => window.player.playing)).toBe(true);
  return page.frames()[1];
}

test("finish is advisory and custom sharing requires host confirmation", async ({ page }) => {
  const frame = await setup(page);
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
  expect(await frame.evaluate(() => window.game.share())).toBe("unavailable");
  await frame.evaluate(() => window.game.finish());
  await expect.poll(() => page.evaluate(() => window.rounds)).toBe(2);
});

async function request(frame) {
  await frame.evaluate(() => {
    window.request = window.game.share({
      text: "Personal best",
      image: new Blob(["x"], { type: "image/png" }),
    });
  });
}

test("accepted native shares outlive both deadlines", async ({ page }) => {
  await page.clock.install();
  const frame = await setup(page);
  await page.evaluate(() =>
    Object.defineProperty(navigator, "share", {
      value: () =>
        new Promise((resolve) => {
          window.resolveShare = resolve;
        }),
    }),
  );
  await request(frame);
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("button", { name: "Cancel" })).toBeFocused();
  await expect(dialog.getByRole("heading")).toHaveText("Share this game?");
  await expect(dialog.getByText(page.url(), { exact: true })).toBeVisible();
  await dialog.getByText("Share", { exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await page.clock.fastForward(65000);
  expect(await frame.evaluate(() => window.game.share())).toBe("unavailable");
  await page.evaluate(() => window.resolveShare());
  expect(await frame.evaluate(() => window.request)).toBe("shared");
});

for (const clipboard of [false, true]) {
  test("preview matches " + (clipboard ? "clipboard" : "text-only native share"), async ({ page }) => {
    const frame = await setup(page);
    await page.evaluate((clipboard) => {
      Object.defineProperty(navigator, "canShare", { value: () => false });
      if (clipboard) {
        Object.defineProperty(navigator, "share", { value: undefined });
        Object.defineProperty(navigator, "clipboard", {
          value: {
            writeText: async (text) => {
              window.shared = text;
            },
          },
        });
      }
    }, clipboard);
    await page.setViewportSize({ width: 360, height: 640 });
    await request(frame);
    const dialog = page.getByRole("dialog");
    await expect(dialog.getByText("The image will not be included.")).toBeVisible();
    await expect(dialog.locator("img")).toHaveCount(0);
    await dialog.getByText(clipboard ? "Copy link" : "Share", { exact: true }).click();
    expect(await frame.evaluate(() => window.request)).toBe(clipboard ? "copied" : "shared");
    if (clipboard) {
      const toast = page.getByRole("status").filter({ hasText: "Link copied" });
      await expect(toast).toBeInViewport();
      await expect(page.getByRole("button", { name: "Share", exact: true })).toBeVisible();
      await expect(toast).toHaveCount(0);
    }
    expect(await page.evaluate(() => window.shared)).toEqual(
      clipboard ? "Personal best\n" + page.url() : ["Personal best", page.url(), undefined],
    );
  });
}

test("keyboard cancellation throttles prompts only until the cooldown expires", async ({ page }) => {
  await page.clock.install();
  const frame = await setup(page);
  await request(frame);
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByText("Cancel")).toBeFocused();
  await page.keyboard.press("Enter");
  expect(await frame.evaluate(() => window.request)).toBe("cancelled");
  expect(await page.evaluate(() => !!window.shared)).toBe(false);
  expect(await frame.evaluate(() => window.game.share())).toBe("unavailable");
  await page.clock.fastForward(31000);
  await request(frame);
  await expect(dialog.getByRole("checkbox")).toHaveCount(0);
  await dialog.getByText("Cancel").click();
  expect(await frame.evaluate(() => window.request)).toBe("cancelled");
});

test("host can disable requests without disabling its toolbar", async ({ page }) => {
  const frame = await setup(page, false);
  expect(await frame.evaluate(() => window.game.share())).toBe("unavailable");
  await page.getByRole("button", { name: "Share", exact: true }).click();
  expect(await page.evaluate(() => window.shared[1])).toBe(page.url());
});

test("held keys cannot confirm and an idle prompt expires", async ({ page }) => {
  await page.clock.install();
  const frame = await setup(page);
  await request(frame);
  const dialog = page.getByRole("dialog");
  const accept = dialog.getByRole("button", { name: "Share", exact: true });
  await accept.focus();
  for (const key of ["Enter", " "]) {
    expect(
      await accept.evaluate(
        (button, key) =>
          button.dispatchEvent(
            new KeyboardEvent("keydown", { key, repeat: true, bubbles: true, cancelable: true }),
          ),
        key,
      ),
    ).toBe(false);
  }
  await page.clock.fastForward(56000);
  expect(await frame.evaluate(() => window.request)).toBe("cancelled");
  await expect(dialog).toHaveCount(0);
  expect(await page.evaluate(() => !!window.shared)).toBe(false);
});

test("long messages open at the beginning with fixed confirmation controls", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 640 });
  const frame = await setup(page);
  await frame.evaluate(() => {
    window.request = window.game.share({ text: "First line\n" + "One more line\n".repeat(120) });
  });
  const dialog = page.getByRole("dialog");
  const content = dialog.locator(".share-preview");
  const cancel = dialog.getByText("Cancel");
  await expect(cancel).toBeFocused();
  await expect(dialog.getByRole("heading")).toBeInViewport();
  await expect(content).toHaveJSProperty("scrollTop", 0);
  await expect(dialog).toHaveJSProperty("scrollTop", 0);
  expect(await content.evaluate((el) => el.scrollHeight > el.clientHeight)).toBe(true);
  await content.evaluate((el) => {
    el.scrollTop = el.scrollHeight;
  });
  await expect(dialog.getByRole("heading")).toBeInViewport();
  await expect(dialog.getByText("Share", { exact: true })).toBeInViewport();
  await expect(cancel).toBeInViewport();
  await cancel.click();
  expect(await frame.evaluate(() => window.request)).toBe("cancelled");
});

for (const reason of ["NotAllowedError", "AbortError"]) {
  test("shell handles native share rejection: " + reason, async ({ page }) => {
    await setup(page);
    await page.evaluate((name) => {
      Object.defineProperty(navigator, "share", {
        value: async () => {
          window.attempted = true;
          throw new DOMException("Rejected", name);
        },
      });
    }, reason);
    const share = page.locator(".metadata .share");
    await share.click();
    await expect.poll(() => page.evaluate(() => window.attempted)).toBe(true);
    await expect(share).toBeEnabled();
    if (reason === "AbortError") await expect(page.getByRole("dialog")).toHaveCount(0);
    else await expect(page.getByRole("button", { name: "Telegram" })).toBeVisible();
  });
}
