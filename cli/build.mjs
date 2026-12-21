import { mkdtemp, readdir, readFile, realpath, rm, open } from "node:fs/promises";
import { basename, dirname, join, relative, resolve, sep } from "node:path";
import { tmpdir } from "node:os";
import { zipSync } from "fflate";
import { output, within } from "../dist/platforms/shared.js";
import { exporter as web } from "../dist/platforms/web/exporter.js";
import { exporter as gamebudgie } from "../dist/platforms/gamebudgie/exporter.js";
import { singleHtml } from "./html.mjs";

async function archive(root) {
  const files = Object.create(null);
  for (const entry of await readdir(root, { recursive: true, withFileTypes: true })) {
    if (!entry.isFile() || entry.name === ".gitkeep") continue;
    const file = join(entry.parentPath, entry.name);
    const name = relative(root, file).split(sep).join("/");
    if (name.includes("\\") || name.includes(":") || name === "__proto__")
      throw new Error("Invalid archive path: " + name);
    files[name] = await readFile(file);
  }
  return zipSync(files);
}

/** Shared syntax for CLI help and argument errors. */
export const buildUsage = "gamebudgie build [source] [output] [--platform html|web|gamebudgie]";

/** Build a standalone document, static site or platform upload archive. */
export async function buildGame(args) {
  const targets = { html: gamebudgie, web, gamebudgie };
  const paths = [];
  let platform;
  const usage = "Usage: " + buildUsage;
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === "--platform") {
      if (platform !== undefined || !Object.hasOwn(targets, args[i + 1])) throw new Error(usage);
      platform = args[++i];
    } else if (!arg || arg.startsWith("-") || paths.length === 2) throw new Error(usage);
    else paths.push(arg);
  }
  platform ??= "html";
  const [source = ".", destination] = paths;
  const root = await realpath(source);
  const suffix = platform === "html" ? ".html" : platform === "web" ? "-site" : "-" + platform + ".zip";
  const dest = resolve(destination ?? join(dirname(root), basename(root) + suffix));
  if (platform === "web") return output(root, dest, web);
  const file = join(await realpath(dirname(dest)), basename(dest));
  if (within(root, file)) throw new Error("Output must be outside the source");
  const temp = await mkdtemp(join(tmpdir(), "gb-artifact-"));
  try {
    const staged = await output(root, join(temp, "game"), targets[platform]);
    const bytes = platform === "html" ? await singleHtml(staged) : await archive(staged);
    const handle = await open(file, "wx");
    try {
      await handle.writeFile(bytes);
    } catch (error) {
      await handle.close();
      await rm(file, { force: true });
      throw error;
    } finally {
      await handle.close();
    }
    return file;
  } finally {
    await rm(temp, { recursive: true, force: true });
  }
}
