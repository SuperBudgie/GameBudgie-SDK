#!/usr/bin/env node
import { cp, mkdtemp, readFile, realpath, rm, writeFile, stat } from "node:fs/promises";
import { createReadStream } from "node:fs";
import { createServer } from "node:http";
import { dirname, extname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { tmpdir } from "node:os";
import { exists, output, validate, within } from "../dist/platforms/shared.js";
import { exporter as web } from "../dist/platforms/web/exporter.js";
import { exporter as gamebudgie } from "../dist/platforms/gamebudgie/exporter.js";

const sdkRoot = dirname(dirname(fileURLToPath(import.meta.url)));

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
    root = await output(source, join(temp, "site"), web);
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
        command === "build" ? web : gamebudgie,
      ),
    );
  } else if (command === "export") {
    const exporter = args[0] === "web" ? web : args[0] === "gamebudgie" ? gamebudgie : undefined;
    if (!exporter) throw new Error("Unknown export platform");
    console.log(await output(args[1] ?? ".", args[2] ?? "game-" + exporter.id, exporter));
  } else if (command === "dev") {
    const port = Number(args[1] ?? 4173);
    if (!Number.isInteger(port) || port < 0 || port > 65535) throw new Error("Invalid port");
    await dev(args[0] ?? ".", port);
  } else {
    console.log(
      "gamebudgie create <id> | validate <source> | dev <source> [port] | build <source> <output> | pack <source> <output> | export <platform> <source> <output>",
    );
    if (command && command !== "--help") process.exitCode = 1;
  }
}

main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
