import { cp, mkdir, readFile, readdir, realpath, lstat, rm, stat } from "node:fs/promises";
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { validateManifest } from "../dist/protocol.js";

const sdkRoot = dirname(dirname(fileURLToPath(import.meta.url)));

/** Check path containment by segments so sibling prefixes cannot match. */
export const within = (root, path) => {
  const rel = relative(root, path);
  return rel === "" || (!rel.startsWith(".." + sep) && rel !== ".." && !isAbsolute(rel));
};
export const exists = async (path) => {
  try {
    await lstat(path);
    return true;
  } catch (error) {
    if (error.code === "ENOENT") return false;
    throw error;
  }
};
const reserved = new Set(["_sdk", "node_modules", ".git"]);

/** Reject links and special files before copying any part of the source tree. */
async function checkTree(root) {
  for (const entry of await readdir(root, { withFileTypes: true })) {
    if (reserved.has(entry.name)) throw new Error("Reserved path in game source: " + entry.name);
    const path = join(root, entry.name);
    if (entry.isSymbolicLink() || (!entry.isFile() && !entry.isDirectory()))
      throw new Error("Unsupported file: " + path);
    if (entry.isDirectory()) await checkTree(path);
  }
}

/**
 * Resolve the game directory and verify its manifest against the files on disk.
 *
 * @param source - Directory supplied on the command line.
 * @returns Canonical root and validated manifest.
 */
export async function validate(source) {
  const root = await realpath(source);
  await checkTree(root);
  const manifest = JSON.parse(await readFile(join(root, "game.json"), "utf8"));
  validateManifest(manifest);
  const entry = resolve(root, manifest.entry);
  if (!within(root, entry) || !(await stat(entry)).isFile()) throw new Error("Game entry is not a file");
  return { root, manifest };
}

// Both output layouts resolve imports relative to the game, including offline builds.
export async function copyGame(root, destination) {
  await mkdir(destination, { recursive: true });
  for (const entry of await readdir(root)) {
    await cp(join(root, entry), join(destination, entry), {
      recursive: true,
      errorOnExist: true,
      force: false,
    });
  }
  await cp(join(sdkRoot, "dist"), join(destination, "_sdk"), { recursive: true });
  await cp(join(sdkRoot, "LICENSE"), join(destination, "_sdk", "LICENSE"));
}

/**
 * Create a fresh output directory and remove partial copies on failure.
 *
 * @param source - Game source directory.
 * @param dest - New directory under an existing parent.
 * @param exporter - Destination-specific packaging implementation.
 * @returns Absolute output path.
 */
export async function output(source, dest, exporter) {
  const { root } = await validate(source);
  const target = resolve(dest);
  // Refuse overwrite and recursive source/output relationships, including symlinked parents.
  const parent = await realpath(dirname(target));
  const actual = join(parent, target.split(sep).at(-1));
  if (within(root, actual) || within(actual, root) || (await exists(actual)))
    throw new Error("Output must be a new directory outside the source");
  await mkdir(actual);
  try {
    await exporter.export({ root, destination: actual, sdkRoot });
  } catch (error) {
    await rm(actual, { recursive: true, force: true });
    throw error;
  }
  return actual;
}

