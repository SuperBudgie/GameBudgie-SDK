import { randomUUID } from "node:crypto";
import { cp, mkdir, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { validateManifest } from "../src/protocol.js";
import { exists } from "../platforms/shared.js";

const sdkRoot = resolve(dirname(fileURLToPath(import.meta.url)), "../..");

// Keep the lock template under a neutral filename so npm packs it with the CLI.
// Scaffolding should not need network access or run dependency install scripts.
async function writeProjectFiles(target: string, name: string) {
  const npm = join(sdkRoot, "dist", "cli", "starter");
  const project = JSON.parse(await readFile(join(npm, "project.json"), "utf8"));
  const lock = JSON.parse(await readFile(join(npm, "lock.json"), "utf8"));
  project.name = name;
  lock.name = name;
  lock.packages[""].name = name;
  await writeFile(join(target, "package.json"), JSON.stringify(project, null, 2) + "\n");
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
