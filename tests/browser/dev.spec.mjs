import { test, expect } from "@playwright/test";
import { mkdtemp, cp, readFile, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { spawn, execFileSync } from "node:child_process";

async function withPreview(prepare, run) {
  const source = await mkdtemp(join(tmpdir(), "gb-browser-dev-"));
  let child, exited;
  try {
    await cp("templates/canvas", source, { recursive: true });
    await prepare(source);
    child = spawn(process.execPath, [resolve("dist/cli/gamebudgie.js"), "dev", source, "--port", "0"]);
    exited = new Promise((resolve) => child.once("exit", resolve));
    let logs = "";
    child.stdout.on("data", (data) => (logs += data));
    child.stderr.on("data", (data) => (logs += data));
    await expect.poll(() => logs).toMatch(/Game preview: http:\/\/127\.0\.0\.1:\d+/);
    const url = logs.match(/Game preview: (http:\/\/127\.0\.0\.1:\d+)/)[1];
    await run(source, url);
  } finally {
    if (child) {
      child.kill();
      await exited;
    }
    await rm(source, { recursive: true, force: true });
  }
}

test("template imports share initialization in dev and require web output", async ({ page }) => {
  await withPreview(
    async (source) => {
      const entry = join(source, "index.html");
      const main = join(source, "src/game.js");
      await writeFile(
        entry,
        (await readFile(entry, "utf8")).replace(
          "</body>",
          '<template id="extra"><script type="module" src="./extra.js"></script></template></body>',
        ),
      );
      await writeFile(main, 'import "../shared.js";\n' + (await readFile(main, "utf8")));
      await writeFile(join(source, "shared.js"), "globalThis.initCount = (globalThis.initCount ?? 0) + 1;");
      await writeFile(
        join(source, "extra.js"),
        'import "./shared.js"; document.body.dataset.count = String(globalThis.initCount);',
      );
    },
    async (source, url) => {
      await page.goto(url);
      await expect(page.getByRole("button", { name: "Menu", exact: true })).toBeEnabled();
      const body = page.frameLocator("iframe").locator("body");
      await body.evaluate((el) => el.append(el.querySelector("#extra").content.cloneNode(true)));
      await expect(body).toHaveAttribute("data-count", "1");
      expect(() =>
        execFileSync(process.execPath, [resolve("dist/cli/gamebudgie.js"), "build", source], {
          stdio: "pipe",
        }),
      ).toThrow(/Standalone templates support only inline JSON scripts/);
    },
  );
});

test("development player reloads after a successful source edit", async ({ page }) => {
  await withPreview(
    () => {},
    async (source, url) => {
      await page.goto(url);
      await expect(page.getByRole("button", { name: "Menu", exact: true })).toBeEnabled();
      await checkFullscreen(page);
      const path = join(source, "game.json");
      const manifest = JSON.parse(await readFile(path, "utf8"));
      manifest.title = "Updated Game";
      delete manifest.translations;
      await writeFile(path, JSON.stringify(manifest));
      await expect(page).toHaveTitle("Updated Game", { timeout: 10000 });
      await expect(page.getByRole("button", { name: "Menu", exact: true })).toBeEnabled();
    },
  );
});

test("default build plays from a single local file while offline", async ({ page }) => {
  const dir = await mkdtemp(join(tmpdir(), "gb-file-"));
  try {
    const { pathToFileURL } = await import("node:url");
    const cli = resolve("dist/cli/gamebudgie.js");
    execFileSync(process.execPath, [cli, "create", "demo"], { cwd: dir });
    const root = join(dir, "demo");
    await writeFile(
      join(root, "assets", "dot.svg"),
      '<svg xmlns="http://www.w3.org/2000/svg" width="2" height="2"></svg>',
    );
    const index = join(root, "index.html");
    await writeFile(
      index,
      (await readFile(index, "utf8"))
        .replace(
          "</head>",
          `<link id="print-only" rel="stylesheet" media="print" href="./print.css">
         <style>
           #inline-url { filter: url("./assets/effects.svg#embedded") }
           #inline-set { background-image: image-set("./assets/dot.svg" 1x) }
           #inline-url { background-image: url("./assets/dot.svg") }
         </style></head>`,
        )
        .replace(
          "</body>",
          `<svg><image href="./assets/dot.svg"/><image xlink:href="./assets/dot.svg"/><use href="#local"/></svg>
        <object data="./assets/dot.svg"></object>
        <template><script type="application/json">{"ok":true}</script></template>
        <div id="inline-set"></div><div id="inline-url"></div>
        <div id="attribute" style="background-image:url('./assets/dot.svg')"></div>
        <div id="attribute-set" style="background-image:image-set('./assets/dot.svg' 1x)"></div></body>`,
        ),
    );
    await writeFile(join(root, "print.css"), "#game{display:none!important}");
    await writeFile(
      join(root, "assets/effects.svg"),
      '<svg xmlns="http://www.w3.org/2000/svg"><filter id="linked"><feGaussianBlur stdDeviation="2"/></filter><filter id="embedded"><feGaussianBlur stdDeviation="3"/></filter></svg>',
    );
    const css = join(root, "style.css");
    await writeFile(
      css,
      (await readFile(css, "utf8")) +
        'body{background-image:url("./assets/dot.svg")} #inline-set{filter:url("./assets/effects.svg#linked")}',
    );
    execFileSync(process.execPath, [cli, "build"], { cwd: root });
    await rm(root, { recursive: true });
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    // WebKit's offline emulation can block the initial file navigation itself.
    const requests = [];
    await page.route(/^https?:/i, (route) => {
      requests.push(route.request().url());
      return route.abort();
    });
    await page.goto(pathToFileURL(join(dir, "demo.html")).href);
    await expect(page).toHaveTitle("Demo");
    const close = page.locator(".bar .close");
    await expect(close).toBeHidden();
    await expect(page.locator(".metadata .share")).toBeVisible();
    await expect(page.locator('meta[name="description"]')).toHaveAttribute(
      "content",
      "Play Demo in your browser.",
    );
    const game = page.frameLocator("iframe");
    const pause = page.getByRole("button", { name: "Menu", exact: true });
    await expect(pause).toBeEnabled();
    const faces = await page.evaluate(
      async () => (await document.fonts.load('1000 26px "GameBudgie Nunito"')).length,
    );
    expect(faces).toBeGreaterThan(0);
    await expect
      .poll(() => game.locator("#scene").evaluate((c) => c.getContext("2d").getImageData(1, 1, 1, 1).data[3]))
      .toBe(255);
    expect(await game.locator("body").evaluate((b) => getComputedStyle(b).backgroundImage)).toContain(
      "data:image/svg",
    );
    for (const [selector, fragment] of [
      ["#inline-set", "linked"],
      ["#inline-url", "embedded"],
    ]) {
      const filter = await game.locator(selector).evaluate((el) => getComputedStyle(el).filter);
      expect(filter).toContain("data:image/svg+xml");
      expect(filter).toContain("#" + fragment);
    }
    for (const [selector, attribute] of [
      ["image:first-child", "href"],
      ["image:nth-child(2)", "xlink:href"],
      ["object", "data"],
    ]) {
      await expect(game.locator(selector)).toHaveAttribute(attribute, /^data:image\/svg\+xml;base64,/);
    }
    await expect(game.locator("use")).toHaveAttribute("href", "#local");
    expect(
      await game.locator("template").evaluate((el) => el.content.querySelector("script").textContent),
    ).toBe('{"ok":true}');
    // The original asset directory was deleted before navigation.
    for (const selector of ["#inline-set", "#inline-url", "#attribute", "#attribute-set"]) {
      const background = await game.locator(selector).evaluate((el) => getComputedStyle(el).backgroundImage);
      expect(background).toContain("data:image/svg");
      expect(background).not.toContain("dot.svg");
    }
    await expect(game.locator("#print-only")).toHaveAttribute("media", "print");
    await expect(game.locator("#game")).toBeVisible();
    await page.emulateMedia({ media: "print" });
    await expect(game.locator("#game")).toBeHidden();
    await page.emulateMedia({ media: "screen" });
    await expect(game.locator("#game")).toBeVisible();
    await pause.click();
    await page.getByRole("button", { name: "Resume", exact: true }).click();
    await pause.click();
    await page.getByRole("button", { name: "Mute", exact: true }).click();
    await expect(page.getByRole("button", { name: "Unmute", exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Restart", exact: true }).click();
    await expect(pause).toBeEnabled();
    await checkFullscreen(page);
    await expect(close).toBeHidden();
    expect(requests).toEqual([]);
    expect(errors).toEqual([]);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

async function checkFullscreen(page, deny = false) {
  const button = page.getByRole("button", { name: "Fullscreen", exact: true });
  if (!(await page.evaluate(() => document.fullscreenEnabled))) {
    await expect(button).toBeDisabled();
    return;
  }
  // Observe the actual request. Missing calls and unexpected failures must still fail this test.
  await page.evaluate((deny) => {
    const original = Element.prototype.requestFullscreen;
    window.fullscreenResult = "pending";
    Element.prototype.requestFullscreen = function (...args) {
      Element.prototype.requestFullscreen = original;
      const request = deny
        ? Promise.reject(new DOMException("Permission denied", "NotAllowedError"))
        : original.apply(this, args);
      request.then(
        () => (window.fullscreenResult = "entered"),
        (error) => (window.fullscreenResult = error.name),
      );
      return request;
    };
  }, deny);
  await button.click();
  const result = () => page.evaluate(() => window.fullscreenResult);
  await expect.poll(result).not.toBe("pending");
  const outcome = await result();
  if (deny) expect(outcome).toBe("NotAllowedError");
  if (["NotAllowedError", "TypeError", "SecurityError"].includes(outcome)) {
    expect(await page.evaluate(() => document.fullscreenElement === null)).toBe(true);
    await expect(button).toHaveAttribute("aria-pressed", "false");
    await expect(page.getByRole("button", { name: "Menu", exact: true })).toBeEnabled();
    return;
  }
  expect(outcome).toBe("entered");
  const menu = page.getByRole("button", { name: "Menu", exact: true });
  const icon = () =>
    menu.evaluate((el) => getComputedStyle(el, "::before").getPropertyValue("--button-icon"));
  const fullscreenIcon = await icon();
  await expect(menu).toHaveCSS("font-size", "0px");
  await expect(page.locator(".bar > button:visible")).toHaveCount(2);
  await menu.click();
  await expect(page.locator(".tools")).toBeInViewport({ ratio: 0.99 });
  await menu.click();
  await page.getByRole("button", { name: "Exit fullscreen", exact: true }).click();
  await expect.poll(() => page.evaluate(() => !document.fullscreenElement)).toBe(true);
  await expect.poll(icon).toBe(fullscreenIcon);
  await expect(button).toHaveAttribute("aria-pressed", "false");
}

test("fullscreen permission rejection keeps the player usable", async ({ page }) => {
  await page.goto("http://127.0.0.1:4173");
  const pause = page.getByRole("button", { name: "Menu", exact: true });
  await expect(pause).toBeEnabled();
  await checkFullscreen(page, true);
  await pause.click();
  await expect(page.getByRole("button", { name: "Resume", exact: true })).toBeVisible();
});
