import { analyze } from "eslint-scope";
import { parse as parseModule } from "acorn";
import { simple } from "acorn-walk";
import { readFile } from "node:fs/promises";
import { dirname, extname, join, resolve } from "node:path";
import { build } from "esbuild";
import { parse, serialize } from "parse5";
import { normalizeImageSets } from "../dist/platforms/resources.js";
import { within } from "../dist/platforms/shared.js";

const media = {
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
};
// Restrict the bundler to the already validated staging tree.
function local(root, base, ref) {
  if (/^(?:[a-z]+:|[/\\\\])/i.test(ref)) throw Error("Unsupported standalone reference: " + ref);
  const path = resolve(base, decodeURIComponent(ref.split(/[?#]/)[0]));
  if (!within(root, path)) throw Error("Resource outside game: " + ref);
  return path;
}
async function bundle(root, entry) {
  const result = await build({
    entryPoints: [entry],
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
          api.onResolve({ filter: /.*/ }, (args) => {
            if (args.kind === "entry-point") return { path: entry };
            if (args.path.startsWith("data:") && args.kind === "url-token")
              return { path: args.path, external: true };
            if (
              (args.kind === "import-statement" || args.kind === "dynamic-import") &&
              !args.path.startsWith(".")
            )
              throw Error("Use relative game imports: " + args.path);
            return { path: local(root, args.resolveDir, args.path) };
          });
          api.onLoad({ filter: /\.css$/i }, async ({ path }) => ({
            loader: "css",
            contents: normalizeImageSets(await readFile(path, "utf8")),
          }));
          api.onLoad({ filter: /\.m?js$/ }, async ({ path }) => {
            let contents = await readFile(path, "utf8");
            // Resolve literal module-relative asset URLs before esbuild moves the module.
            const refs = [];
            const ast = parseModule(contents, { sourceType: "module", ecmaVersion: "latest", ranges: true });
            // Only unresolved references can refer to the browser's URL constructor.
            const scope = analyze(ast, { sourceType: "module", ecmaVersion: 2024, ignoreEval: true });
            const globals = new Set(scope.globalScope.through.map((ref) => ref.identifier));
            simple(ast, {
              NewExpression(node) {
                const [pathArg, base] = node.arguments;
                if (
                  node.callee.type === "Identifier" &&
                  node.callee.name === "URL" &&
                  globals.has(node.callee) &&
                  node.arguments.length === 2 &&
                  pathArg.type === "Literal" &&
                  typeof pathArg.value === "string" &&
                  base.type === "MemberExpression" &&
                  !base.computed &&
                  base.property.name === "url" &&
                  base.object.type === "MetaProperty" &&
                  base.object.meta.name === "import" &&
                  base.object.property.name === "meta"
                )
                  refs.push(pathArg);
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
  if (result.outputFiles.length !== 1) throw Error("Link CSS from the HTML entry for standalone builds");
  return result.outputFiles[0].text;
}

/** Inline the staged game and its local modules for direct offline playback. */
export async function singleHtml(root) {
  const manifest = await readFile(join(root, "game.json"), "utf8");
  const entry = join(root, JSON.parse(manifest).entry);
  const doc = parse(await readFile(entry, "utf8"));
  const base = dirname(entry);
  const license = await readFile(join(root, "_sdk/LICENSE"), "utf8");
  let modules = 0;
  function inline(node, tag, code) {
    node.nodeName = node.tagName = tag;
    node.attrs = tag === "script" ? [{ name: "type", value: "module" }] : [];
    node.childNodes = [{ nodeName: "#text", value: code, parentNode: node }];
  }
  async function visit(node) {
    const attrs = Object.fromEntries((node.attrs ?? []).map((a) => [a.name, a.value]));
    if (node.tagName === "script") {
      if (attrs.type !== "module" || !attrs.src || ++modules > 1)
        throw Error("Standalone builds require one external module entry");
      const code = await bundle(root, local(root, base, attrs.src));
      const data = Buffer.from(manifest).toString("base64");
      const prefix =
        'const fetch=(input,...args)=>globalThis.fetch(input==="./game.json"||input==="game.json"?"data:application/json;base64,' +
        data +
        '":input,...args);\n';
      inline(node, "script", (prefix + code).replace(/<\/script/gi, "<\\/script"));
    } else if (node.tagName === "link" && attrs.rel?.toLowerCase().split(/\s+/).includes("stylesheet")) {
      const css = await bundle(root, local(root, base, attrs.href));
      // Keep link semantics, including media, alternate styles and disabled state.
      if (attrs.integrity) throw Error("Use build --platform web for stylesheets with integrity checks");
      node.attrs.find((a) => a.name === "href").value =
        "data:text/css;charset=utf-8;base64," + Buffer.from(css).toString("base64");
    } else {
      if (attrs.srcset || node.tagName === "base") throw Error("Use build --platform web for base or srcset");
      for (const a of node.attrs ?? []) {
        if (!["src", "poster"].includes(a.name) && !(node.tagName === "link" && a.name === "href")) continue;
        if (a.value.startsWith("data:")) continue;
        const path = local(root, base, a.value),
          mime = media[extname(path).toLowerCase()];
        if (!mime) throw Error("Unsupported standalone media: " + a.value);
        a.value = "data:" + mime + ";base64," + (await readFile(path)).toString("base64");
      }
    }
    for (const child of node.childNodes ?? []) await visit(child);
  }
  await visit(doc);
  if (!modules) throw Error("Missing game module entry");
  // Keep the same shell and player as dev. Escape embedded HTML as script data.
  const shell = await readFile(new URL("./site/index.html", import.meta.url), "utf8");
  const result = await build({
    stdin: {
      contents: `
      import {createPlayer} from "./_sdk/player.js";
      import {localizedGame} from "./_sdk/i18n.js";
      const manifest=JSON.parse(${JSON.stringify(manifest)});
      const embeddedHtml=${JSON.stringify(serialize(doc))};
      document.title=localizedGame(manifest,navigator.language).title;
      createPlayer({root:document.querySelector("#player"),manifest,
        gameBase:new URL("./",location.href),trustedLocal:true,embeddedHtml});
    `,
      resolveDir: root,
    },
    write: false,
    bundle: true,
    format: "esm",
    target: "es2022",
    minify: true,
  });
  const script = result.outputFiles[0].text;
  return (
    shell.replace(
      '<script type="module" src="./player.js"></script>',
      () => '<script type="module">' + script + "</script>",
    ) +
    "\n<!-- GameBudgie SDK license\n" +
    license.replaceAll("--", "- -") +
    "\n-->\n"
  );
}
