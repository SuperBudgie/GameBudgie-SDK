import type { PlatformExporter } from "../exporter.js";
import { copyGame, validateLayout } from "../shared.js";

/** Export a portable first-party game directory. */
export const exporter: PlatformExporter = {
  capabilities: ["storage"],
  adapterEntry: "platforms/gamebudgie/adapter.js",
  validate(context) {
    return validateLayout(context, this);
  },
  id: "gamebudgie",
  async export(context) {
    const { destination } = context;
    await copyGame(context, destination, this.adapterEntry);
  },
};
