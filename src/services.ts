import type { PlatformAdapter, AdType, AdResult } from "./platform.js";

function operationError(code: "STORAGE_READ_FAILED" | "STORAGE_WRITE_FAILED", cause: unknown) {
  return new StorageError(
    cause instanceof DOMException && cause.name === "SecurityError" ? "STORAGE_UNAVAILABLE" : code,
    cause,
  );
}
type Code = "STORAGE_UNAVAILABLE" | "STORAGE_INVALID_VALUE" | "STORAGE_READ_FAILED" | "STORAGE_WRITE_FAILED";
/** A stable error code with the underlying failure retained as cause. */
export class StorageError extends Error {
  /** Identify a failed storage operation. */
  constructor(
    readonly code: Code,
    cause?: unknown,
  ) {
    super(code, { cause });
  }
}

/** Scope serialized values to one game and keep missing keys distinct from JSON null. */
export function storageFor(adapter: PlatformAdapter, id: string, signal: AbortSignal, ready: () => boolean) {
  function scope(key: string) {
    if (!ready() || signal.aborted || !adapter.getItem || !adapter.setItem || !adapter.removeItem)
      throw new StorageError("STORAGE_UNAVAILABLE");
    return "gamebudgie:storage:" + id + ":" + key;
  }
  return {
    async get<T = unknown>(key: string): Promise<T | undefined> {
      const name = scope(key);
      try {
        const raw = await adapter.getItem!(name);
        return raw === null ? undefined : (JSON.parse(raw) as T);
      } catch (error) {
        throw operationError("STORAGE_READ_FAILED", error);
      }
    },
    async set(key: string, value: unknown) {
      const name = scope(key);
      let json: string;
      try {
        json = JSON.stringify(value);
        if (json === undefined || new TextEncoder().encode(json).length > 262144)
          throw new Error("Expected JSON up to 256 KiB");
      } catch (error) {
        throw new StorageError("STORAGE_INVALID_VALUE", error);
      }
      try {
        await adapter.setItem!(name, json);
      } catch (error) {
        throw operationError("STORAGE_WRITE_FAILED", error);
      }
    },
    async remove(key: string) {
      const name = scope(key);
      try {
        await adapter.removeItem!(name);
      } catch (error) {
        throw operationError("STORAGE_WRITE_FAILED", error);
      }
    },
  };
}

/** Each presentation owns its suspension until settlement or cancellation. */
export function adsFor(
  adapter: PlatformAdapter,
  signal: AbortSignal,
  ready: () => boolean,
  pause: (value: boolean) => void,
) {
  let state: "available" | "presenting" | "closure-unknown" = "available";
  function isSupported(type: AdType) {
    try {
      return ready() && !signal.aborted && !!adapter.showAd && adapter.isAdSupported?.(type) === true;
    } catch {
      return false;
    }
  }
  async function show(type: AdType): Promise<AdResult> {
    if (state !== "available" || !isSupported(type)) return "unavailable";
    const request = new AbortController();
    const deadline = adapter.adTimeoutMs ?? 60000;
    state = "presenting";
    return new Promise((resolve) => {
      let settled = false,
        released = false;
      const timer = setTimeout(
        () => finish("failed", true),
        deadline > 0 && deadline <= 2147483647 ? deadline : 60000,
      );
      function release() {
        if (released) return;
        released = true;
        state = "available";
        pause(false);
      }
      function cancel() {
        finish("failed");
      }
      function finish(result: AdResult, timeout = false) {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        signal.removeEventListener("abort", cancel);
        resolve(
          result === "completed" || result === "skipped" || result === "unavailable" ? result : "failed",
        );
        if (timeout) {
          state = "closure-unknown";
          request.abort();
        } else {
          if (signal.aborted) request.abort();
          release();
        }
      }
      function confirmClosed() {
        if (settled && !released && !signal.aborted) release();
      }
      signal.addEventListener("abort", cancel, { once: true });
      pause(true);
      if (settled) return;
      try {
        Promise.resolve(adapter.showAd!(type, request.signal, confirmClosed)).then(
          (result) => finish(result),
          () => finish("failed"),
        );
      } catch {
        finish("failed");
      }
    });
  }
  return {
    isSupported,
    show,
    get state() {
      return signal.aborted ? ("disposed" as const) : state;
    },
  };
}
