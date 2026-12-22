#!/usr/bin/env node
import { existsSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { Command, InvalidArgumentError, Option } from "commander";
import { isGameName } from "../src/protocol.js";
import { validate, within } from "../platforms/shared.js";
import { exporter as web } from "../platforms/web/exporter.js";
import { buildGame, platforms, type Platform } from "./build.js";
import { createProject } from "./create.js";
import { dev } from "./server.js";

// npm runs scripts at the package root, even when invoked inside a game.
// Only infer a nested source for collection packages and omitted arguments.
function defaultSource(): string {
  const { INIT_CWD: origin, npm_package_json: pkg, npm_lifecycle_event: event } = process.env;
  if (!origin || !pkg || !event || dirname(resolve(pkg)) !== process.cwd() || existsSync("game.json"))
    return ".";
  return within(process.cwd(), origin) && existsSync(join(origin, "game.json")) ? origin : ".";
}

function gameName(value: string) {
  if (!isGameName(value)) throw new InvalidArgumentError("Use lowercase letters, digits and single hyphens.");
  return value;
}

function portNumber(value: string) {
  if (!/^\d+$/.test(value) || Number(value) > 65535)
    throw new InvalidArgumentError("Expected a port from 0 to 65535.");
  return Number(value);
}

// Commander normally keeps the last value. Reject duplicates to catch scripting mistakes.
function singleOption<T>(flags: string, description: string, parse: (value: string) => T) {
  return new Option(flags, description).argParser((value, previous) => {
    if (previous !== undefined) throw new InvalidArgumentError("Specify this option only once.");
    return parse(value);
  });
}

const program = new Command()
  .name("gamebudgie")
  .description("Create, validate, run and build H5 games.")
  .showHelpAfterError();

program
  .command("create")
  .description("Scaffold a new game")
  .argument("<name>", "Game slug and default directory", gameName)
  .argument("[directory]", "New project directory")
  .action(async (name: string, directory?: string) => {
    console.log("Created " + (await createProject(name, directory)));
  });

program
  .command("validate")
  .description("Check the game source and manifest")
  .argument("[source]", "Game directory (defaults to the current game)")
  .action(async (source = defaultSource()) => {
    const { manifest } = await validate(source);
    console.log("Valid game: " + manifest.name + " (" + manifest.id + ")");
  });

const preview = program
  .command("dev")
  .description("Serve a game with live reload")
  .argument("[source]", "Game directory (defaults to the current game)")
  .argument("[port]", "Legacy positional port", portNumber)
  .addOption(singleOption("--port <port>", "Loopback port (default: 4173)", portNumber))
  .action(async (source = defaultSource(), port: number | undefined, options: { port?: number }) => {
    if (port !== undefined && options.port !== undefined) preview.error("Specify the port only once.");
    await dev(source, options.port ?? port ?? 4173, web);
  });

program
  .command("build")
  .description("Build a standalone HTML file, website or upload ZIP")
  .argument("[source]", "Game directory (defaults to the current game)")
  .argument("[output]", "New output path outside the source")
  .addOption(
    singleOption(
      "--platform <format>",
      "Output format: " + platforms.join(", ") + " (default: html)",
      (value) => {
        if (!platforms.includes(value))
          throw new InvalidArgumentError("Expected one of " + platforms.join(", ") + ".");
        return value as Platform;
      },
    ),
  )
  .action(async (source = defaultSource(), output: string | undefined, options: { platform?: Platform }) => {
    console.log(await buildGame(source, output, options.platform));
  });

program.parseAsync().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
