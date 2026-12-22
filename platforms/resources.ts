import { parse, walk } from "css-tree";
import parseSrcset from "parse-srcset";

const mediaSources = new Set(["img", "audio", "video", "source", "track", "embed", "iframe"]);

/** Enumerate resource URLs without treating navigation links as game files. */
export function* mediaReferences(tag: string, attrs: Record<string, string>): Generator<string> {
  if (mediaSources.has(tag) || (tag === "input" && attrs.type?.toLowerCase() === "image")) {
    if (attrs.src) yield attrs.src;
  }
  if (tag === "video" && attrs.poster) yield attrs.poster;
  if (tag === "object" && attrs.data) yield attrs.data;
  if (tag === "image" || tag === "use") {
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
    if (node.type === "Url") refs.push({ url: node.value, kind: "asset" });
    return undefined;
  });
  return refs;
}
