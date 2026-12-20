#!/usr/bin/env node
import {
  cp,
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  realpath,
  lstat,
  rm,
  writeFile,
  stat,
} from "node:fs/promises";
import { createReadStream } from "node:fs";
import { createServer } from "node:http";
import { dirname, extname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { tmpdir } from "node:os";
import { validateManifest } from "../dist/protocol.js";

const sdkRoot = dirname(dirname(fileURLToPath(import.meta.url)));

/** Check path containment by segments so sibling prefixes cannot match. */
const within = (root, path) => {
  const rel = relative(root, path);
  return rel === "" || (!rel.startsWith(".." + sep) && rel !== ".." && !isAbsolute(rel));
};
const exists = async (path) => {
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
async function validate(source) {
  const root = await realpath(source);
  await checkTree(root);
  const manifest = JSON.parse(await readFile(join(root, "game.json"), "utf8"));
  validateManifest(manifest);
  const entry = resolve(root, manifest.entry);
  if (!within(root, entry) || !(await stat(entry)).isFile()) throw new Error("Game entry is not a file");
  return { root, manifest };
}

// Both output layouts resolve imports relative to the game, including offline builds.
async function copyGame(root, destination) {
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
 * @param standalone - Include the player shell around the game when true.
 * @returns Absolute output path.
 */
async function output(source, dest, standalone) {
  const { root } = await validate(source);
  const target = resolve(dest);
  // Refuse overwrite and recursive source/output relationships, including symlinked parents.
  const parent = await realpath(dirname(target));
  const actual = join(parent, target.split(sep).at(-1));
  if (within(root, actual) || within(actual, root) || (await exists(actual)))
    throw new Error("Output must be a new directory outside the source");
  await mkdir(actual);
  try {
    if (standalone) {
      await copyGame(root, join(actual, "game"));
      await cp(join(sdkRoot, "cli", "site", "index.html"), join(actual, "index.html"));
      await cp(join(sdkRoot, "cli", "site", "player.js"), join(actual, "player.js"));
    } else {
      await copyGame(root, actual);
    }
  } catch (error) {
    await rm(actual, { recursive: true, force: true });
    throw error;
  }
  return actual;
}

const mime = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".webp": "image/webp",
  ".mp3": "audio/mpeg",
  ".ogg": "audio/ogg",
  ".wav": "audio/wav",
  ".wasm": "application/wasm",
  ".glb": "model/gltf-binary",
};

/** Serve an isolated build snapshot so preview requests cannot read the project tree. */
async function dev(source, port) {
  const temp = await mkdtemp(join(tmpdir(), "gamebudgie-"));
  let root;
  try {
    root = await output(source, join(temp, "site"), true);
  } catch (error) {
    await rm(temp, { recursive: true, force: true });
    throw error;
  }
  const server = createServer(async (req, res) => {
    try {
      if (!["GET", "HEAD"].includes(req.method)) {
        res.writeHead(405).end();
        return;
      }
      const pathname = decodeURIComponent(new URL(req.url, "http://localhost").pathname);
      let path = resolve(root, "." + pathname);
      if (!within(root, path)) {
        res.writeHead(403).end();
        return;
      }
      if ((await stat(path)).isDirectory()) path = join(path, "index.html");
      // Resolve the final file again after directory index selection.
      if (!within(root, await realpath(path)) || !(await stat(path)).isFile()) {
        res.writeHead(404).end();
        return;
      }
      res.writeHead(200, {
        "Content-Type": mime[extname(path)] ?? "application/octet-stream",
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
      });
      if (req.method === "HEAD") {
        res.end();
        return;
      }
      createReadStream(path)
        .on("error", () => res.destroy())
        .pipe(res);
    } catch {
      res.writeHead(404).end();
    }
  });
  const close = async () => {
    server.close();
    await rm(temp, { recursive: true, force: true });
  };
  server.once("error", async (error) => {
    console.error(error.message);
    process.exitCode = 1;
    await close();
  });
  process.once("SIGINT", close);
  process.once("SIGTERM", close);
  server.listen(port, "127.0.0.1", () =>
    console.log("Game preview: http://127.0.0.1:" + server.address().port),
  );
}

async function main() {
  const [command, ...args] = process.argv.slice(2);
  if (command === "create") {
    const name = args[0];
    if (!name || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(name))
      throw new Error("Usage: gamebudgie create <game-id>");
    const target = resolve(name);
    if (await exists(target)) throw new Error("Target already exists");
    await cp(join(sdkRoot, "templates", "canvas"), target, {
      recursive: true,
      errorOnExist: true,
      force: false,
    });
    const manifest = JSON.parse(await readFile(join(target, "game.json"), "utf8"));
    manifest.id = name;
    manifest.title = name
      .split("-")
      .map((word) => word[0].toUpperCase() + word.slice(1))
      .join(" ");
    await writeFile(join(target, "game.json"), JSON.stringify(manifest, null, 2) + "\n");
    console.log("Created " + target);
  } else if (command === "validate") {
    const { manifest } = await validate(args[0] ?? ".");
    console.log("Valid game: " + manifest.id);
  } else if (command === "build" || command === "pack") {
    console.log(
      await output(
        args[0] ?? ".",
        args[1] ?? (command === "build" ? "game-site" : "game-package"),
        command === "build",
      ),
    );
  } else if (command === "dev") {
    const port = Number(args[1] ?? 4173);
    if (!Number.isInteger(port) || port < 0 || port > 65535) throw new Error("Invalid port");
    await dev(args[0] ?? ".", port);
  } else {
    console.log(
      "gamebudgie create <id> | validate <source> | dev <source> [port] | build <source> <output> | pack <source> <output>",
    );
    if (command && command !== "--help") process.exitCode = 1;
  }
}

main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
