import { GameRuntime, type SDKOptions } from "./runtime.js";
import { createAdapter } from "./binding.js";
export type { SDKOptions, Unsubscribe } from "./runtime.js";
export { StorageError } from "./services.js";

/** A fully connected SDK instance. */
export type GameSDK = Omit<GameRuntime, "initialization">;

/** Connect to the selected platform. The optional signal cancels startup only. */
export async function createGameSDK(options: SDKOptions): Promise<GameSDK> {
  const { signal } = options;
  signal?.throwIfAborted();
  const runtime = new GameRuntime(
    options,
    options.adapter ?? createAdapter(options.locale ?? navigator.language),
  );
  const cancel = () => runtime.dispose();
  signal?.addEventListener("abort", cancel, { once: true });
  try {
    if (signal?.aborted) cancel();
    await runtime.initialization;
    signal?.throwIfAborted();
    return runtime;
  } finally {
    signal?.removeEventListener("abort", cancel);
  }
}
