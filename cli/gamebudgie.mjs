#!/usr/bin/env node
import { cp, mkdir, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { exists, output, validate } from "../dist/platforms/shared.js";
import { exporter as web } from "../dist/platforms/web/exporter.js";
import { exporter as gamebudgie } from "../dist/platforms/gamebudgie/exporter.js";

import { dev, preview } from "./server.mjs";

const sdkRoot = dirname(dirname(fileURLToPath(import.meta.url)));

// Keep output outside the game source, including when run from inside it.
function defaultOutput(source, suffix) {
  const root = resolve(source);
  return join(dirname(root), basename(root) + "-" + suffix);
}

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
    const { manifest } = await validate(args[0] ?? ".");
    console.log("Valid game: " + manifest.id);
  } else if (command === "build" || command === "pack") {
    console.log(
      await output(
        args[0] ?? ".",
        args[1] ?? defaultOutput(args[0] ?? ".", command === "build" ? "site" : "package"),
        command === "build" ? web : gamebudgie,
      ),
    );
  } else if (command === "export") {
    const exporter = args[0] === "web" ? web : args[0] === "gamebudgie" ? gamebudgie : undefined;
    if (!exporter) throw new Error("Unknown export platform");
    console.log(
      await output(args[1] ?? ".", args[2] ?? defaultOutput(args[1] ?? ".", exporter.id), exporter),
    );
  } else if (command === "dev") {
    await dev(...serverOptions(args, "."), web);
  } else if (command === "preview") {
    await preview(...serverOptions(args, defaultOutput(".", "site")));
  } else {
    console.log(
      "gamebudgie create <id> [directory] | validate <source> | dev [source] [--port port] | preview [output] [--port port] | build <source> <output> | pack <source> <output> | export <platform> <source> <output>",
    );
    if (command && command !== "--help") process.exitCode = 1;
  }
}

main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
