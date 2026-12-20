import { copyGame } from "../shared.mjs";

/** Export a portable first-party game directory. */
export const exporter = {
  id: "gamebudgie",
  async export({ root, destination }) {
    await copyGame(root, destination);
  },
};
