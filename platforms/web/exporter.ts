import type { PlatformExporter } from "../exporter.js";
import { cp } from "node:fs/promises";
import { join } from "node:path";
import { copyGame, validateLayout } from "../shared.js";

/** Export a trusted standalone site with the first-party player. */
export const exporter: PlatformExporter = {
  capabilities: ["storage"],
  adapterEntry: "platforms/gamebudgie/adapter.js",
  validate(context) {
    return validateLayout(context, this, "game", ["index.html", "player.js"]);
  },
  id: "web",
  async export(context) {
    const { destination, sdkRoot } = context;
    await copyGame(context, join(destination, "game"), this.adapterEntry);
    await cp(join(sdkRoot, "dist", "cli", "site", "index.html"), join(destination, "index.html"));
    await cp(join(sdkRoot, "dist", "cli", "site", "player.js"), join(destination, "player.js"));
  },
};
