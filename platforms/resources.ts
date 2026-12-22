import { parse, walk } from "css-tree";
import parseSrcset from "parse-srcset";

const mediaSources = new Set(["img", "audio", "video", "source", "track", "embed", "iframe"]);

/** SVG elements that load an image from href or xlink:href. */
export function isSvgImage(tag: string): boolean {
  return tag === "image" || tag === "feImage";
}

/** Enumerate resource URLs without treating navigation links as game files. */
export function* mediaReferences(tag: string, attrs: Record<string, string>): Generator<string> {
  if (mediaSources.has(tag) || (tag === "input" && attrs.type?.toLowerCase() === "image")) {
    if (attrs.src) yield attrs.src;
  }
  if (tag === "video" && attrs.poster) yield attrs.poster;
  if (tag === "object" && attrs.data) yield attrs.data;
  if (isSvgImage(tag) || tag === "use") {
    const href = attrs.href ?? attrs["xlink:href"];
    if (href) yield href;
  }
  if (
    tag === "link" &&
    attrs.href &&
    attrs.rel
      ?.toLowerCase()
      .split(/\s+/)
      .some((rel) => ["icon", "apple-touch-icon", "preload", "modulepreload"].includes(rel))
  )
    yield attrs.href;
  // A data URL may itself contain commas. Split candidates according to srcset syntax.
  const candidates =
    tag === "link" ? attrs.imagesrcset : tag === "img" || tag === "source" ? attrs.srcset : undefined;
  if (candidates) for (const candidate of parseSrcset(candidates)) yield candidate.url;
}

// Only direct strings are image candidates. Nested type("image/png") describes the format.
function isImageSet(name?: string) {
  const normalized = name?.toLowerCase();
  return normalized === "image-set" || normalized === "-webkit-image-set";
}

/**
 * Expose quoted image candidates to the standalone bundler as URL tokens.
 * Wrap the original string in place so escapes, comments and descriptors survive.
 */
export function normalizeImageSets(code: string, inline = false): string {
  const ast = parse(code, {
    context: inline ? "declarationList" : "stylesheet",
    positions: true,
    parseCustomProperty: true,
  });
  const parts: string[] = [];
  let offset = 0;
  walk(ast, function (node) {
    if (node.type !== "String" || !node.loc || !isImageSet(this.function?.name)) return;
    const { start, end } = node.loc;
    parts.push(code.slice(offset, start.offset), "url(", code.slice(start.offset, end.offset), ")");
    offset = end.offset;
  });
  return parts.length ? parts.join("") + code.slice(offset) : code;
}

/**
 * Extract static CSS URLs and stylesheet imports, ignoring comments and ordinary strings.
 * Inline declarations use their HTML document as the URL base.
 */
export function cssReferences(code: string, inline = false) {
  const refs: { url: string; kind: "asset" | "css" }[] = [];
  const ast = parse(code, { context: inline ? "declarationList" : "stylesheet", parseCustomProperty: true });
  walk(ast, function (node) {
    if (
      node.type === "Atrule" &&
      node.name.toLowerCase() === "import" &&
      node.prelude?.type === "AtrulePrelude"
    ) {
      const first = node.prelude.children.first;
      if (first?.type === "String" || first?.type === "Url") refs.push({ url: first.value, kind: "css" });
      return this.skip;
    }
    if (node.type === "Url" || (node.type === "String" && isImageSet(this.function?.name)))
      refs.push({ url: node.value, kind: "asset" });
    return undefined;
  });
  return refs;
}
