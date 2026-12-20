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
export function storageFor(adapter: PlatformAdapter, id: string, signal: AbortSignal) {
  function scope(key: string) {
    if (signal.aborted || !adapter.getItem || !adapter.setItem || !adapter.removeItem)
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
  let busy = false;
  function isSupported(type: AdType) {
    return ready() && !signal.aborted && !!adapter.showAd && adapter.isAdSupported?.(type) === true;
  }
  async function show(type: AdType): Promise<AdResult> {
    if (busy || !isSupported(type)) return "unavailable";
    busy = true;
    const request = new AbortController();
    return new Promise((resolve) => {
      let settled = false;
      const deadline = adapter.adTimeoutMs ?? 60000;
      const timer = setTimeout(cancel, deadline > 0 && deadline <= 2147483647 ? deadline : 60000);
      function cancel() {
        finish("failed", true);
      }
      function finish(result: AdResult, cancelled = false) {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        signal.removeEventListener("abort", cancel);
        // A timed-out presentation may still be visible. Require a new runtime.
        if (cancelled) request.abort();
        else busy = false;
        pause(false);
        resolve(
          result === "completed" || result === "skipped" || result === "unavailable" ? result : "failed",
        );
      }
      signal.addEventListener("abort", cancel, { once: true });
      pause(true);
      if (settled) return;
      try {
        Promise.resolve(adapter.showAd!(type, request.signal)).then(
          (result) => finish(result),
          () => finish("failed"),
        );
      } catch {
        finish("failed");
      }
    });
  }
  return { isSupported, show };
}
