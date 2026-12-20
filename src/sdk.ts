import { GameRuntime, type SDKOptions } from "./runtime.js";
import { createAdapter } from "./binding.js";
export type { SDKOptions, Unsubscribe } from "./runtime.js";
export { StorageError } from "./services.js";

/** Browser SDK with the adapter selected by the distribution. */
export class GameSDK extends GameRuntime {
  /** Use the packaged adapter unless the caller supplies one. */
  constructor(options: SDKOptions) {
    super(options, options.adapter ?? createAdapter(options.locale ?? navigator.language));
  }
}

/** Create a runtime and await its initialization before using platform services. */
export function createGameSDK(options: SDKOptions): GameSDK {
  return new GameSDK(options);
}
