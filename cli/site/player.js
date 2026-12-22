import { createPlayer } from "./game/_sdk/player.js";
import { localizedGame } from "./game/_sdk/i18n.js";

const response = await fetch("./game/game.json");
if (!response.ok) throw new Error("Manifest load failed");
const manifest = await response.json();
// This shell and its game are packaged together under the same origin.
createPlayer({
  root: document.querySelector("#player"),
  manifest,
  gameBase: new URL("./game/", location.href),
  trustedLocal: true,
});
const page = localizedGame(manifest, navigator.language);
document.title = page.title;
document.querySelector('meta[name="description"]').content = page.description;
