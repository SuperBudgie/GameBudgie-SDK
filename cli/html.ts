import { parse as parseCss, walk } from "css-tree";
import { analyze } from "eslint-scope";
import { parse as parseModule } from "acorn";
import { simple } from "acorn-walk";
import { readFile } from "node:fs/promises";
import { dirname, extname, join, resolve } from "node:path";
import { build } from "esbuild";
import { parse, serialize, type DefaultTreeAdapterMap } from "parse5";
import { isSvgImage, normalizeImageSets } from "../platforms/resources.js";
import { validateManifest } from "../src/protocol.js";
import { fileURLToPath } from "node:url";
import { renderShell } from "../platforms/web/exporter.js";
import { within } from "../platforms/shared.js";

const media: Record<string, string> = {
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
  ".webp": "image/webp",
  ".svg": "image/svg+xml",
  ".mp3": "audio/mpeg",
  ".ogg": "audio/ogg",
  ".wav": "audio/wav",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
  ".mp4": "video/mp4",
  ".webm": "video/webm",
};
// Restrict the bundler to the already validated staging tree.
function local(root: string, base: string, ref: string) {
  if (/^(?:[a-z]+:|[/\\\\])/i.test(ref)) throw Error("Unsupported standalone reference: " + ref);
  const path = resolve(base, decodeURIComponent(ref.split(/[?#]/)[0] ?? ""));
  if (!within(root, path)) throw Error("Resource outside game: " + ref);
  return path;
}
// Style attributes are declaration lists. Replace only URL tokens so custom
// properties, priorities, quoted content and comments keep their original syntax.
async function inlineDeclarations(root: string, base: string, source: string) {
  const code = normalizeImageSets(source, true);
  const ast = parseCss(code, { context: "declarationList", positions: true, parseCustomProperty: true });
  const urls: { start: number; end: number; ref: string }[] = [];
  walk(ast, (node) => {
    if (node.type === "Url" && node.loc && node.value && !/^(#|data:)/i.test(node.value)) {
      urls.push({ start: node.loc.start.offset, end: node.loc.end.offset, ref: node.value });
    }
  });
  let result = code;
  for (const { start, end, ref } of urls.reverse()) {
    const data = await mediaUrl(root, base, ref);
    result = result.slice(0, start) + "url(" + JSON.stringify(data) + ")" + result.slice(end);
  }
  return result;
}

async function mediaUrl(root: string, base: string, ref: string) {
  const path = local(root, base, ref);
  const mime = media[extname(path).toLowerCase()];
  if (!mime) throw Error("Unsupported standalone media: " + ref);
  const fragment = ref.includes("#") ? ref.slice(ref.indexOf("#")) : "";
  return "data:" + mime + ";base64," + (await readFile(path)).toString("base64") + fragment;
}

// Inline stylesheets use the document directory as their base. Imported
// stylesheets continue to resolve their own resources relative to their files.
async function bundle(root: string, entry: string, stylesheet?: string) {
  const result = await build({
    ...(stylesheet === undefined
      ? { entryPoints: [entry] }
      : {
          stdin: {
            contents: normalizeImageSets(stylesheet),
            loader: "css" as const,
            resolveDir: dirname(entry),
          },
        }),
    bundle: true,
    write: false,
    format: "esm",
    target: "es2022",
    minify: true,
    logLevel: "silent",
    legalComments: "inline",
    loader: Object.fromEntries(Object.keys(media).map((ext) => [ext, "dataurl"])),
    plugins: [
      {
        name: "local-game",
        setup(api) {
          api.onResolve({ filter: /.*/ }, async (args) => {
            if (args.kind === "entry-point") return { path: entry };
            if (/^(data:|#)/i.test(args.path) && args.kind === "url-token")
              return { path: args.path, external: true };
            if (
              (args.kind === "import-statement" || args.kind === "dynamic-import") &&
              !args.path.startsWith(".")
            )
              throw Error("Use relative game imports: " + args.path);
            // Resolve the file separately from its SVG fragment, which selects
            // a filter, mask or symbol inside the embedded document.
            if (args.kind === "url-token" && args.path.includes("#"))
              return { path: await mediaUrl(root, args.resolveDir, args.path), external: true };
            return { path: local(root, args.resolveDir, args.path) };
          });
          api.onLoad({ filter: /\.css$/i }, async ({ path }) => ({
            loader: "css",
            contents: normalizeImageSets(await readFile(path, "utf8")),
          }));
          api.onLoad({ filter: /\.m?js$/ }, async ({ path }) => {
            let contents = await readFile(path, "utf8");
            // Resolve literal module-relative asset URLs before esbuild moves the module.
            const refs: { start: number; end: number; value: string }[] = [];
            const ast = parseModule(contents, { sourceType: "module", ecmaVersion: "latest", ranges: true });
            // Only unresolved references can refer to the browser's URL constructor.
            // Acorn produces ESTree nodes but its declarations allow a broader directive shape.
            const scope = analyze(ast as Parameters<typeof analyze>[0], {
              sourceType: "module",
              ecmaVersion: 2024,
              ignoreEval: true,
            });
            if (!scope.globalScope) throw new Error("Missing module scope");
            const globals = new Set(scope.globalScope.through.map((ref) => ref.identifier));
            simple(ast, {
              NewExpression(node) {
                const [pathArg, base] = node.arguments;
                if (
                  node.callee.type === "Identifier" &&
                  node.callee.name === "URL" &&
                  globals.has(node.callee) &&
                  node.arguments.length === 2 &&
                  pathArg?.type === "Literal" &&
                  typeof pathArg.value === "string" &&
                  base?.type === "MemberExpression" &&
                  !base.computed &&
                  base.property.type === "Identifier" &&
                  base.property.name === "url" &&
                  base.object.type === "MetaProperty" &&
                  base.object.meta.name === "import" &&
                  base.object.property.name === "meta"
                )
                  refs.push({ start: pathArg.start, end: pathArg.end, value: pathArg.value });
              },
            });
            // Replace only literal ranges, from right to left to preserve source offsets.
            for (const { start, end, value: ref } of refs.reverse()) {
              const asset = local(root, dirname(path), ref);
              const mime =
                asset === join(root, "game.json") ? "application/json" : media[extname(asset).toLowerCase()];
              if (!mime) throw Error("Unsupported standalone asset: " + ref);
              const url = "data:" + mime + ";base64," + (await readFile(asset)).toString("base64");
              contents = contents.slice(0, start) + JSON.stringify(url) + contents.slice(end);
            }
            return { contents, loader: "js" };
          });
        },
      },
    ],
  });
  if (result.outputFiles.length !== 1 || !result.outputFiles[0])
    throw Error("Link CSS from the HTML entry for standalone builds");
  return result.outputFiles[0].text;
}

/** Inline the staged game and its local modules for direct offline playback. */
export async function singleHtml(root: string) {
  const manifest = await readFile(join(root, "game.json"), "utf8");
  const metadata: unknown = JSON.parse(manifest);
  validateManifest(metadata);
  const entry = join(root, metadata.entry);
  const doc = parse(await readFile(entry, "utf8"));
  const base = dirname(entry);
  const license = await readFile(join(root, "_sdk/LICENSE"), "utf8");
  let modules = 0;
  async function visit(node: DefaultTreeAdapterMap["node"], inert = false): Promise<void> {
    if (!("tagName" in node)) {
      if ("childNodes" in node) for (const child of node.childNodes) await visit(child, inert);
      return;
    }
    const attrs = Object.fromEntries((node.attrs ?? []).map((a) => [a.name, a.value]));
    const style = node.attrs.find((a) => a.name === "style");
    if (style) style.value = await inlineDeclarations(root, base, style.value);
    if (node.tagName === "style") {
      for (const child of node.childNodes) {
        if ("value" in child) {
          const css = await bundle(root, entry, child.value);
          child.value = css.replace(/<\/style/gi, "<\\/style");
        }
      }
    } else if (node.tagName === "script") {
      // Independent bundles would initialize shared imports again on template activation.
      if (inert) {
        const mime = attrs.type?.split(";")[0]?.trim().toLowerCase();
        const json = mime === "application/json" || mime === "text/json" || mime?.endsWith("+json");
        if (attrs.src === undefined && json) return;
        throw Error(
          "Standalone templates support only inline JSON scripts. Move executable code to the main module or use build --platform web.",
        );
      }
      if (attrs.type !== "module" || !attrs.src || ++modules > 1)
        throw Error("Standalone builds require one external module entry");
      const code = await bundle(root, local(root, base, attrs.src));
      const data = Buffer.from(manifest).toString("base64");
      const prefix =
        'const fetch=(input,...args)=>globalThis.fetch(input==="./game.json"||input==="game.json"?"data:application/json;base64,' +
        data +
        '":input,...args);\n';
      const value = (prefix + code).replace(/<\/script/gi, "<\\/script");
      node.attrs = [{ name: "type", value: "module" }];
      node.childNodes = [{ nodeName: "#text", value, parentNode: node }];
    } else if (node.tagName === "link" && attrs.rel?.toLowerCase().split(/\s+/).includes("stylesheet")) {
      const href = node.attrs.find((a) => a.name === "href");
      if (!href) throw new Error("Stylesheet link requires an href");
      const css = await bundle(root, local(root, base, href.value));
      // Keep link semantics, including media, alternate styles and disabled state.
      if (attrs.integrity) throw Error("Use build --platform web for stylesheets with integrity checks");
      href.value = "data:text/css;charset=utf-8;base64," + Buffer.from(css).toString("base64");
    } else {
      if (attrs.srcset || attrs.imagesrcset || node.tagName === "base")
        throw Error("Use build --platform web for base or srcset");
      for (const a of node.attrs ?? []) {
        // parse5 stores xlink:href as local name "href" plus a prefix.
        const href = a.name === "href";
        const svgImage = href && isSvgImage(node.tagName);
        const object = node.tagName === "object" && a.name === "data";
        if (href && node.tagName === "use") {
          // Browsers restrict external SVG use targets even when encoded as data URLs.
          if (a.value.trim().startsWith("#")) continue;
          throw Error("Use build --platform web for external SVG <use>: " + a.value);
        }
        if (!svgImage && !object && !["src", "poster"].includes(a.name) && !(node.tagName === "link" && href))
          continue;
        const ref = a.value.trim();
        if (/^data:/i.test(ref) || (svgImage && ref.startsWith("#"))) continue;
        if (
          (svgImage || object) &&
          !media[extname(ref.split(/[?#]/)[0] ?? "").toLowerCase()]?.startsWith("image/")
        )
          throw Error("Unsupported standalone " + node.tagName + " resource: " + ref);
        a.value = await mediaUrl(root, base, ref);
      }
    }
    if ("content" in node) await visit(node.content, true);
    for (const child of node.childNodes) await visit(child, inert);
  }
  await visit(doc);
  if (!modules) throw Error("Missing game module entry");
  // Keep the same shell and player as dev. Escape embedded HTML as script data.
  const embeddedPreview = {
    cover: metadata.cover ? await mediaUrl(root, root, metadata.cover) : undefined,
    video: metadata.video ? await mediaUrl(root, root, metadata.video) : undefined,
  };
  const shell = await renderShell(fileURLToPath(new URL("./site/index.html", import.meta.url)), metadata);
  const result = await build({
    stdin: {
      contents: `
      import {createPlayer} from "./player.js";
      import {localizedGame} from "./i18n.js";
      const manifest=JSON.parse(${JSON.stringify(manifest)});
      const embeddedHtml=${JSON.stringify(serialize(doc))};
      const page=localizedGame(manifest,navigator.language);
      document.title=page.title;
      document.querySelector('meta[name="description"]').content=page.description;
      createPlayer({root:document.querySelector("#player"),manifest,
        gameBase:new URL("./",location.href),trustedLocal:true,embeddedHtml,embeddedPreview:${JSON.stringify(embeddedPreview)}});
    `,
      resolveDir: fileURLToPath(new URL("../src/", import.meta.url)),
    },
    // Controller games never mount the companion. Exclude the scene from
    // these single-file exports instead of embedding an unused mesh.
    plugins:
      metadata.input?.movement || metadata.input?.actions?.length
        ? [
            {
              name: "omit-companion",
              setup(builder) {
                builder.onLoad({ filter: /[/\\]companion[/\\]index\.js$/ }, () => ({
                  contents: "export function mountCompanion() {}",
                }));
              },
            },
          ]
        : [],
    write: false,
    bundle: true,
    format: "esm",
    target: "es2022",
    minify: true,
  });
  const script = result.outputFiles[0]?.text;
  if (!script) throw new Error("Missing bundled player script");
  return (
    shell.replace(
      /<script type="module">[\s\S]*?<\/script>/,
      () => '<script type="module">' + script + "</script>",
    ) +
    "\n<!-- GameBudgie SDK license\n" +
    license.replaceAll("--", "- -") +
    "\n-->\n"
  );
}
