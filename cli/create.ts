import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { cp, mkdir, mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { validateManifest } from "../src/protocol.js";
import { exists } from "../platforms/shared.js";

const sdkRoot = resolve(dirname(fileURLToPath(import.meta.url)), "../..");

// Never run npm's resolver inside a newly created game: npm may discover a
// parent workspace and write its lockfile instead of the game's own lockfile.
async function resolveProjectLock(project: string) {
  const directory = await mkdtemp(join(tmpdir(), "gamebudgie-lock-"));
  try {
    await writeFile(join(directory, "package.json"), project);
    const args = [
      "install",
      "--package-lock-only",
      "--ignore-scripts",
      "--no-audit",
      "--no-fund",
      "--workspaces=false",
    ];
    const npmCli = process.env.npm_execpath;
    if (npmCli) execFileSync(process.execPath, [npmCli, ...args], { cwd: directory, stdio: "pipe" });
    else
      execFileSync(process.platform === "win32" ? "npm.cmd" : "npm", args, {
        cwd: directory,
        stdio: "pipe",
        shell: process.platform === "win32",
      });
    return JSON.parse(await readFile(join(directory, "package-lock.json"), "utf8"));
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

// Resolve the published version instead of embedding the SDK tarball's own integrity hash.
async function writeProjectFiles(target: string, name: string) {
  const project = JSON.parse(await readFile(join(sdkRoot, "templates/npm/project.json"), "utf8"));
  const { version } = JSON.parse(await readFile(join(sdkRoot, "package.json"), "utf8"));
  project.name = name;
  project.devDependencies = { "@gamebudgie/sdk": version };
  const manifest = JSON.stringify(project, null, 2) + "\n";
  const lock = await resolveProjectLock(manifest);
  await writeFile(join(target, "package.json"), manifest);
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
