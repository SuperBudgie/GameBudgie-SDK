import { cssReferences, mediaReferences } from "./resources.js";
import { ignoredSourcePath } from "./source.js";
import { parse as html, type DefaultTreeAdapterMap } from "parse5";
import { init, parse } from "es-module-lexer";
import { readFile, lstat } from "node:fs/promises";
import { join } from "node:path";
import type { Diagnostic } from "./exporter.js";

/** Follow static HTML, CSS and module references using browser URL resolution inside the game directory. */
export async function dependencies(root: string, entry: string, source: boolean) {
  await init;
  const issues: Diagnostic[] = [];
  const seen = new Set<string>();
  const base = new URL("https://game.invalid/package/");
  function error(file: string, ref: string) {
    issues.push({
      code: "INVALID_DEPENDENCY",
      severity: "error",
      file,
      message: "Missing or invalid local dependency: " + ref,
    });
  }
  async function stylesheet(file: string, code: string, inline = false) {
    for (const { url, kind } of cssReferences(code, inline)) await visit(file, url, kind);
  }
  async function visit(file: string, ref: string, kind: "html" | "module" | "css" | "asset"): Promise<void> {
    if (ref.trim().startsWith("#")) return;
    let path: string;
    try {
      const url = new URL(ref, new URL(file, base));
      if (url.origin !== base.origin) return;
      path = decodeURIComponent(url.pathname).slice(base.pathname.length);
      if (
        !url.pathname.startsWith(base.pathname) ||
        !path ||
        path.includes("\\") ||
        path.split("/").includes("..") ||
        path.includes("\0")
      )
        return error(file, ref);
    } catch {
      return error(file, ref);
    }
    if (ignoredSourcePath(path)) return error(file, ref);
    if (source && path.startsWith("_sdk/")) return;
    const key = kind + ":" + path;
    if (seen.has(key)) return;
    seen.add(key);
    const full = join(root, path);
    if (!(await lstat(full).catch(() => null))?.isFile()) return error(file, ref);
    if (kind === "asset") return;
    const code = await readFile(full, "utf8");
    if (kind === "css") return stylesheet(path, code);
    if (kind === "module") return modules(path, code);
    async function walk(node: DefaultTreeAdapterMap["node"]): Promise<void> {
      if ("tagName" in node) {
        const attrs = Object.fromEntries(
          node.attrs.map((a) => [a.prefix ? a.prefix + ":" + a.name : a.name, a.value]),
        );
        for (const url of mediaReferences(node.tagName, attrs)) await visit(path, url, "asset");
        if (attrs.style) await stylesheet(path, attrs.style, true);
        if (node.tagName === "style") {
          for (const child of node.childNodes) if ("value" in child) await stylesheet(path, child.value);
        }
        if ("content" in node) await walk(node.content);
        if (node.tagName === "script") {
          if (attrs.src !== undefined) await visit(path, attrs.src, "module");
          else if (attrs.type === "module")
            for (const child of node.childNodes) if ("value" in child) await modules(path, child.value);
        }
        if (
          node.tagName === "link" &&
          attrs.rel?.toLowerCase().split(/\s+/).includes("stylesheet") &&
          attrs.href !== undefined
        )
          await visit(path, attrs.href, "css");
      }
      if ("childNodes" in node) for (const child of node.childNodes) await walk(child);
    }
    await walk(html(code));
  }
  async function modules(file: string, code: string): Promise<void> {
    let imports;
    try {
      [imports] = parse(code);
    } catch {
      return error(file, "module syntax");
    }
    for (const { n } of imports)
      if (n !== undefined && /^(?:\.{1,2}\/|\/)/.test(n)) await visit(file, n, "module");
  }
  await visit("", entry, "html");
  return issues;
}
