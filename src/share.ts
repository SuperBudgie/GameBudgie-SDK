/** Optional content supplied by the game. Only the player chooses the destination URL. */
export interface GameShare {
  /** Plain text, up to 2,000 UTF-16 code units. */
  text?: string;
  /** Optional PNG, JPEG or WebP attachment, at most 5 MiB. */
  image?: Blob;
}

/** Outcome of one share request, including clipboard fallback. */
export type ShareStatus = "shared" | "copied" | "cancelled" | "unavailable" | "failed";

const formats = new Map([
  ["image/png", "png"],
  ["image/jpeg", "jpg"],
  ["image/webp", "webp"],
]);

/** Validate structured-cloned data again at the host boundary. */
export function isGameShare(value: unknown): value is GameShare {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const { text, image } = value as GameShare;
  return (
    Object.keys(value).every((key) => key === "text" || key === "image") &&
    (text === undefined || (typeof text === "string" && text.length <= 2000)) &&
    (image === undefined ||
      (image instanceof Blob && formats.has(image.type) && image.size > 0 && image.size <= 5 * 1024 * 1024))
  );
}

/** A snapshot of exactly what the host will send after confirmation. */
export interface SharePlan {
  /** Browser operation selected before prompting. */
  method: "native" | "clipboard";
  /** Public destination and supported content only. */
  data: ShareData;
}

/** Resolve capabilities once so the confirmation and operation cannot diverge. */
export function prepareShare(title: string, content: GameShare, file?: File): SharePlan | undefined {
  const data: ShareData = { title };
  if (content.text) data.text = content.text;
  if (["https:", "http:"].includes(location.protocol)) data.url = location.href;
  else if (!file) return;
  if (typeof navigator.share === "function") {
    if (file) data.files = [file];
    else if (content.image) {
      const image = new File([content.image], "game." + formats.get(content.image.type), {
        type: content.image.type,
      });
      try {
        if (navigator.canShare?.({ ...data, files: [image] })) data.files = [image];
      } catch {
        // Some browsers reject file capability probes but still share links.
      }
    }
    return { method: "native", data };
  }
  if (data.url && typeof navigator.clipboard?.writeText === "function") return { method: "clipboard", data };
  return;
}

/** Invoke directly from the host gesture, without recomputing the URL or attachments. */
export async function executeShare(plan?: SharePlan): Promise<ShareStatus> {
  if (!plan) return "unavailable";
  const { method, data } = plan;
  try {
    if (method === "native") {
      await navigator.share(data);
      return "shared";
    }
    await navigator.clipboard.writeText([data.text, data.url].filter(Boolean).join("\n"));
    return "copied";
  } catch (error) {
    return error instanceof DOMException && error.name === "AbortError" ? "cancelled" : "failed";
  }
}

/** Share directly from a top-level game with no host bridge. */
export function shareGame(title: string, content: GameShare, file?: File): Promise<ShareStatus> {
  return executeShare(prepareShare(title, content, file));
}
