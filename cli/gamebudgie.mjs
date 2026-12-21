#!/usr/bin/env node
import { cp, mkdir, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { exists, validate } from "../dist/platforms/shared.js";
import { exporter as web } from "../dist/platforms/web/exporter.js";
import { buildGame } from "./build.mjs";

import { dev } from "./server.mjs";

const sdkRoot = dirname(dirname(fileURLToPath(import.meta.url)));

function serverOptions(args, defaultSource) {
  const positional = [];
  let port;
  for (let i = 0; i < args.length; i++) {
    if (args[i] === "--port") {
      if (port !== undefined || i + 1 === args.length) throw new Error("Invalid port");
      port = args[++i];
    } else if (args[i].startsWith("-")) throw new Error("Unknown option: " + args[i]);
    else positional.push(args[i]);
  }
  if (positional.length > 2 || (port !== undefined && positional.length > 1))
    throw new Error("Expected a directory and optional port");
  port = Number(port ?? positional[1] ?? 4173);
  if (!Number.isInteger(port) || port < 0 || port > 65535) throw new Error("Invalid port");
  return [positional[0] ?? defaultSource, port];
}

async function main() {
  const [command, ...args] = process.argv.slice(2);
  // Collection scripts pass only the game slug. Keep target and output resolution in the SDK.
  if (args[0] === "--game" && ["dev", "build", "validate"].includes(command)) {
    const [, id, ...rest] = args;
    if (!id || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(id)) throw new Error("Expected a game ID under games/");
    const source = join("games", id);
    if (command === "build") {
      const [target = "html", ...extra] = rest;
      if (extra.length || !["html", "web", "gamebudgie"].includes(target))
        throw new Error("Expected html, web or gamebudgie");
      await mkdir("output", { recursive: true });
      const suffix = { html: ".html", web: "-web", gamebudgie: ".zip" }[target];
      args.splice(0, args.length, target, source, join("output", id + suffix));
    } else args.splice(0, args.length, source, ...rest);
  }
  if (command === "create") {
    const [name, directory = name] = args;
    if (!name || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(name) || args.length > 2)
      throw new Error("Usage: gamebudgie create <game-id> [directory]");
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
      const manifestPath = join(target, "game.json");
      const manifest = JSON.parse(await readFile(manifestPath, "utf8"));
      const templateTitle = manifest.title;
      manifest.id = name;
      manifest.title = name
        .split("-")
        .map((word) => word[0].toUpperCase() + word.slice(1))
        .join(" ");
      // The generated game title is the fallback until the author translates it.
      for (const translation of Object.values(manifest.translations ?? {})) delete translation.title;
      await writeFile(manifestPath, JSON.stringify(manifest, null, 2) + "\n");
      const htmlPath = join(target, manifest.entry);
      const html = await readFile(htmlPath, "utf8");
      await writeFile(htmlPath, html.replaceAll(templateTitle, manifest.title));
    } catch (error) {
      await rm(target, { recursive: true, force: true });
      throw error;
    }
    console.log("Created " + target);
  } else if (command === "validate") {
    if (args.length > 1)
      throw new Error("Usage: gamebudgie validate [source] or gamebudgie validate --game <id>");
    const { manifest } = await validate(args[0] ?? ".");
    console.log("Valid game: " + manifest.id);
  } else if (command === "build") {
    console.log(await buildGame(args));
  } else if (command === "dev") {
    await dev(...serverOptions(args, "."), web);
  } else {
    console.log(
      `gamebudgie create <id> [directory]
gamebudgie validate [source]
gamebudgie dev [source] [--port port]
gamebudgie build [html|web|gamebudgie] [source] [output]

Game collections (games/<id>):
gamebudgie validate --game <id>
gamebudgie dev --game <id> [--port port]
gamebudgie build --game <id> [html|web|gamebudgie]`,
    );
    if (command && command !== "--help") process.exitCode = 1;
  }
}

main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
