import { test, expect } from "@playwright/test";
import { mkdtemp, cp, readFile, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { spawn } from "node:child_process";

test("development player reloads after a successful source edit", async ({ page }) => {
  const source = await mkdtemp(join(tmpdir(), "gb-browser-dev-"));
  let child, exited;
  try {
    await cp("templates/canvas", source, { recursive: true });
    child = spawn(process.execPath, [resolve("cli/gamebudgie.mjs"), "dev", source, "--port", "0"]);
    exited = new Promise((resolve) => child.once("exit", resolve));
    let logs = "";
    child.stdout.on("data", (data) => (logs += data));
    child.stderr.on("data", (data) => (logs += data));
    await expect.poll(() => logs).toMatch(/Game preview: http:\/\/127\.0\.0\.1:\d+/);
    const url = logs.match(/Game preview: (http:\/\/127\.0\.0\.1:\d+)/)[1];
    await page.goto(url);
    await expect(page.getByRole("button", { name: "Pause", exact: true })).toBeEnabled();
    const path = join(source, "game.json");
    const manifest = JSON.parse(await readFile(path, "utf8"));
    manifest.title = "Updated Game";
    delete manifest.translations;
    await writeFile(path, JSON.stringify(manifest));
    await expect(page).toHaveTitle("Updated Game", { timeout: 10000 });
    await expect(page.getByRole("button", { name: "Pause", exact: true })).toBeEnabled();
  } finally {
    if (child) {
      child.kill();
      await exited;
    }
    await rm(source, { recursive: true, force: true });
  }
});
