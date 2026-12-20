import { cp } from "node:fs/promises";
import { join } from "node:path";
import { copyGame } from "../shared.mjs";

/** Export a trusted standalone site with the first-party player. */
export const exporter = {
  id: "web",
  async export({ root, destination, sdkRoot }) {
    await copyGame(root, join(destination, "game"));
    await cp(join(sdkRoot, "cli", "site", "index.html"), join(destination, "index.html"));
    await cp(join(sdkRoot, "cli", "site", "player.js"), join(destination, "player.js"));
  },
};
