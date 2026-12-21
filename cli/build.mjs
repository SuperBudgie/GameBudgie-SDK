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

/** Build a standalone document, static site or platform upload archive. */
export async function buildGame(args) {
  const usage = "Usage: gamebudgie build [html|web|gamebudgie] [source | --root directory] [output]";
  const rest = [...args];
  const platform = rest[0] === "--root" ? "html" : (rest.shift() ?? "html");
  if (rest[0] === "--root") {
    rest.shift();
    if (!rest[0]) throw new Error(usage);
  }
  const [source = ".", destination] = rest;
  const targets = { html: gamebudgie, web, gamebudgie };
  if (!Object.hasOwn(targets, platform) || rest.length > 2 || rest.some((arg) => arg.startsWith("-")))
    throw new Error(usage);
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
