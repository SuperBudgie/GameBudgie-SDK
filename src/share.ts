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

/** Use the host page URL or a trusted HTML export. Never expose a local file path. */
export async function shareGame(title: string, content: GameShare, file?: File): Promise<ShareStatus> {
  try {
    const hosted = ["https:", "http:"].includes(location.protocol);
    if (!hosted && !file) return "unavailable";
    const data: ShareData = { title };
    if (content.text) data.text = content.text;
    if (hosted) data.url = location.href;
    if (file) data.files = [file];
    else if (content.image) {
      const image = new File([content.image], "game." + formats.get(content.image.type), {
        type: content.image.type,
      });
      if (navigator.canShare?.({ ...data, files: [image] })) data.files = [image];
    }
    if (navigator.share) {
      await navigator.share(data);
      return "shared";
    }
    if (!data.url || !navigator.clipboard?.writeText) return "unavailable";
    await navigator.clipboard.writeText([data.text, data.url].filter(Boolean).join("\n"));
    return "copied";
  } catch (error) {
    return error instanceof DOMException && error.name === "AbortError" ? "cancelled" : "failed";
  }
}
