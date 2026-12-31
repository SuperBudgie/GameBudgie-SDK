import type { GameManifest } from "../../src/protocol.js";
import type { ExportContext, PlatformExporter } from "../exporter.js";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { copyGame, validateLayout } from "../shared.js";

/** Render the English metadata before JavaScript selects a browser locale. */
export async function renderShell(path: string, manifest: GameManifest): Promise<string> {
  const shell = await readFile(path, "utf8");
  const escape = (value: string) =>
    value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");
  return shell.replace(
    "<title>Game Player</title>",
    () =>
      `<title>${escape(manifest.title)}</title>\n    <meta name="description" content="${escape(manifest.description)}" />`,
  );
}

async function shellFiles({ sdkRoot, manifest }: ExportContext) {
  const site = join(sdkRoot, "dist", "cli", "site");
  return {
    "index.html": await renderShell(join(site, "index.html"), manifest),
    [join("_sdk", "LICENSE")]: await readFile(join(sdkRoot, "LICENSE"), "utf8"),
    [join("_sdk", "companion", "index.js")]: await readFile(
      join(sdkRoot, "dist", "src", "companion", "index.js"),
      "utf8",
    ),
    [join("_sdk", "player.js")]: await readFile(join(site, "player.js"), "utf8"),
  };
}

/** Export a trusted standalone site with the first-party player. */
export const exporter: PlatformExporter = {
  capabilities: ["storage"],
  adapterEntry: "platforms/gamebudgie/adapter.js",
  async validate(context) {
    return validateLayout(
      context,
      this,
      "game",
      context.stage === "artifact" ? await shellFiles(context) : {},
    );
  },
  id: "web",
  async export(context) {
    const { destination } = context;
    await copyGame(context, join(destination, "game"), this.adapterEntry);
    await mkdir(join(destination, "_sdk", "companion"), { recursive: true });
    for (const [file, contents] of Object.entries(await shellFiles(context)))
      await writeFile(join(destination, file), contents);
  },
};
