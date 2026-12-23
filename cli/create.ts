import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { cp, mkdir, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { validateManifest } from "../src/protocol.js";
import { exists } from "../platforms/shared.js";

const sdkRoot = resolve(dirname(fileURLToPath(import.meta.url)), "../..");

// Keep the lock template under a neutral filename so npm packs it with the CLI.
// Normal scaffolding uses the committed lock and executes no install scripts.
async function writeProjectFiles(target: string, name: string) {
  const npm = join(sdkRoot, "templates", "npm");
  const project = JSON.parse(await readFile(join(npm, "project.json"), "utf8"));
  const sdk = "@gamebudgie/sdk";
  project.name = name;
  const spec: string = project.devDependencies[sdk];
  await writeFile(join(target, "package.json"), JSON.stringify(project, null, 2) + "\n");
  let lock;
  if (spec.endsWith("#sdk-baselines/v0.1.0")) {
    // A retained bootstrap snapshot references its branch instead of its own hash.
    // Resolve through npm, since a GitHub tarball install need not contain .git.
    const args = ["install", "--package-lock-only", "--ignore-scripts", "--no-audit", "--no-fund"];
    const npmCli = process.env.npm_execpath;
    if (npmCli) execFileSync(process.execPath, [npmCli, ...args], { cwd: target, stdio: "pipe" });
    else
      execFileSync(process.platform === "win32" ? "npm.cmd" : "npm", args, {
        cwd: target,
        stdio: "pipe",
        shell: process.platform === "win32",
      });
    lock = JSON.parse(await readFile(join(target, "package-lock.json"), "utf8"));
    const resolved: string = lock.packages["node_modules/" + sdk].resolved;
    const revision = resolved.split("#").at(-1);
    if (!revision || !/^[a-f0-9]{40}$/.test(revision))
      throw new Error("npm did not resolve a commit for the SDK baseline");
    project.devDependencies[sdk] = spec.slice(0, spec.lastIndexOf("#") + 1) + revision;
    lock.packages[""].devDependencies[sdk] = project.devDependencies[sdk];
    await writeFile(join(target, "package.json"), JSON.stringify(project, null, 2) + "\n");
  } else {
    lock = JSON.parse(await readFile(join(npm, "lock.json"), "utf8"));
  }
  lock.name = name;
  lock.packages[""].name = name;
  await writeFile(join(target, "package-lock.json"), JSON.stringify(lock, null, 2) + "\n");
  await writeFile(join(target, ".gitignore"), "node_modules/\n");
}

/**
 * Scaffold a game without overwriting an existing project.
 *
 * @param name - Validated game slug.
 * @param directory - Destination, defaulting to the game name.
 * @returns Absolute path of the new project.
 */
export async function createProject(name: string, directory = name) {
  const target = resolve(directory);
  if (await exists(target)) throw new Error("Target already exists");
  await mkdir(dirname(target), { recursive: true });
  // Claim a new directory before copying, so an existing game is never overwritten.
  await mkdir(target);
  try {
    const template = join(sdkRoot, "templates", "canvas");
    for (const entry of await readdir(template))
      await cp(join(template, entry), join(target, entry), {
        recursive: true,
        errorOnExist: true,
        force: false,
      });
    await writeProjectFiles(target, name);
    const manifestPath = join(target, "game.json");
    const manifest: unknown = JSON.parse(await readFile(manifestPath, "utf8"));
    validateManifest(manifest);
    const title = name
      .split("-")
      .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
      .join(" ");
    // Only scaffolding assigns identity. Builds and renames preserve the saved UUID.
    const game = {
      ...manifest,
      id: randomUUID(),
      name,
      title,
      description: `Play ${title} in your browser.`,
    };
    // Keep translated controls, but don't give new games the demo's localized names.
    for (const translation of Object.values(game.translations ?? {})) {
      delete translation.title;
      delete translation.description;
    }
    await writeFile(manifestPath, JSON.stringify(game, null, 2) + "\n");
    const htmlPath = join(target, manifest.entry);
    const html = await readFile(htmlPath, "utf8");
    await writeFile(htmlPath, html.replaceAll(manifest.title, title));
  } catch (error) {
    await rm(target, { recursive: true, force: true });
    throw error;
  }
  return target;
}
