import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { cp, mkdir, mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { validateManifest } from "../src/protocol.js";
import { exists } from "../platforms/shared.js";

const sdkRoot = resolve(dirname(fileURLToPath(import.meta.url)), "../..");

// Locate the npm lock entry for this exact installed package. npm can install
// GitHub dependencies from tarballs, so the package itself may have no .git.
async function installedSnapshotRevision(): Promise<string | undefined> {
  for (let directory = dirname(sdkRoot); ; directory = dirname(directory)) {
    const path = join(directory, "package-lock.json");
    if (await exists(path)) {
      const lock = JSON.parse(await readFile(path, "utf8"));
      const key = relative(directory, sdkRoot).split(sep).join("/");
      const resolved: unknown = lock.packages?.[key]?.resolved;
      if (typeof resolved === "string") {
        const match =
          /^git\+(?:https:\/\/github\.com\/|ssh:\/\/git@github\.com\/)SuperBudgie\/GameBudgie-SDK(?:\.git)?#([a-f0-9]{40})$/.exec(
            resolved,
          );
        if (match) return match[1];
      }
    }
    if (directory === dirname(directory)) return undefined;
  }
}

// Never run npm's resolver inside a newly created game: npm may discover a
// parent workspace and write its lockfile instead of the game's own lockfile.
async function resolveSnapshotLock(project: string) {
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
  if (/#sdk-baselines\/[^#]+$/.test(spec)) {
    // Prefer the installed snapshot's immutable revision and its bundled lock.
    // Resolve the retained branch only when there is no consumer lockfile.
    let revision = await installedSnapshotRevision();
    if (revision) {
      lock = JSON.parse(await readFile(join(npm, "lock.json"), "utf8"));
      const entry = lock.packages["node_modules/" + sdk];
      entry.resolved = entry.resolved.slice(0, entry.resolved.lastIndexOf("#") + 1) + revision;
    } else {
      lock = await resolveSnapshotLock(JSON.stringify(project, null, 2) + "\n");
      const resolved: string = lock.packages["node_modules/" + sdk].resolved;
      revision = resolved.split("#").at(-1);
    }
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
