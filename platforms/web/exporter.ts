import type { GameManifest } from "../../src/protocol.js";
import type { ExportContext, PlatformExporter } from "../exporter.js";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { copyGame, validateLayout } from "../shared.js";

/** Render the English metadata before JavaScript selects a browser locale. */
export async function renderShell(path: string, manifest: GameManifest): Promise<string> {
  const template = await readFile(path, "utf8");
  // A host can redirect this shell to a different manifest after export.
  const shell = usesCompanion(manifest)
    ? template
    : template.replace('<main id="player"', '<main id="player" data-companion="static"');
  const escape = (value: string) =>
    value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");
  return shell.replace(
    "<title>Game Player</title>",
    () =>
      `<title>${escape(manifest.title)}</title>\n    <meta name="description" content="${escape(manifest.description)}" />`,
  );
}

/** Only games without a desktop controller use the companion panel. */
export function usesCompanion({ input }: GameManifest): boolean {
  return !input?.movement && !input?.actions?.length;
}

async function shellFiles({ sdkRoot, manifest }: ExportContext) {
  const site = join(sdkRoot, "dist", "cli", "site");
  const files: Record<string, string> = {
    "index.html": await renderShell(join(site, "index.html"), manifest),
    [join("_sdk", "LICENSE")]: await readFile(join(sdkRoot, "LICENSE"), "utf8"),
    [join("_sdk", "player.js")]: await readFile(join(site, "player.js"), "utf8"),
  };
  if (usesCompanion(manifest)) {
    files[join("_sdk", "companion", "index.js")] = await readFile(
      join(sdkRoot, "dist", "src", "companion", "index.js"),
      "utf8",
    );
  }
  return files;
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
    for (const [file, contents] of Object.entries(await shellFiles(context))) {
      const path = join(destination, file);
      await mkdir(dirname(path), { recursive: true });
      await writeFile(path, contents);
    }
  },
};
