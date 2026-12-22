import { mkdtemp, readdir, readFile, realpath, rm, open } from "node:fs/promises";
import { basename, dirname, join, relative, resolve, sep } from "node:path";
import { tmpdir } from "node:os";
import { zipSync } from "fflate";
import { output, within } from "../platforms/shared.js";
import { exporter as web } from "../platforms/web/exporter.js";
import { exporter as gamebudgie } from "../platforms/gamebudgie/exporter.js";
import { singleHtml } from "./html.js";

async function archive(root: string) {
  const files: Record<string, Uint8Array> = Object.create(null);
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

const targets = { html: gamebudgie, web, gamebudgie };

/** Build formats selected by the command line. */
export type Platform = keyof typeof targets;
/** Names shown in CLI help. */
export const platforms = Object.keys(targets);

/**
 * Build a standalone document, static site or platform upload archive.
 *
 * @param source - Game directory.
 * @param destination - Optional explicit output path.
 * @param platform - Output format selected by the CLI.
 * @returns Absolute path to the finished artifact.
 */
export async function buildGame(source = ".", destination?: string, platform: Platform = "html") {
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
