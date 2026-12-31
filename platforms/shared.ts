import { ignoredSourcePath, SourceError, sourceFiles } from "./source.js";
import { dependencies } from "./dependencies.js";
import type { PlatformExporter, ExportContext, Diagnostic } from "./exporter.js";
import { writeFile, cp, mkdir, readFile, readdir, realpath, lstat, rm, stat } from "node:fs/promises";
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { validateManifest, type GameManifest } from "../src/protocol.js";

function manifestFiles(manifest: GameManifest) {
  return [
    manifest.entry,
    ...(manifest.assets ?? []),
    ...[manifest.cover, manifest.video].filter((p): p is string => !!p),
  ];
}

const sdkRoot = resolve(dirname(fileURLToPath(import.meta.url)), "../..");

/** Check path containment by segments so sibling prefixes cannot match. */
export const within = (root: string, path: string) => {
  const rel = relative(root, path);
  return rel === "" || (!rel.startsWith(".." + sep) && rel !== ".." && !isAbsolute(rel));
};
/** Check existence without following links. */
export const exists = async (path: string) => {
  try {
    await lstat(path);
    return true;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return false;
    throw error;
  }
};
/**
 * Resolve the game directory and verify its manifest against the files on disk.
 *
 * @param source - Directory supplied on the command line.
 * @returns Canonical root, validated manifest and package file list.
 */
export async function validate(source: string) {
  const root = await realpath(source);
  const files = await sourceFiles(root);
  const manifest = JSON.parse(await readFile(join(root, "game.json"), "utf8"));
  validateManifest(manifest);
  for (const file of manifestFiles(manifest)) {
    if (ignoredSourcePath(file)) throw new SourceError(file, "Excluded file in manifest");
  }
  for (const file of [manifest.cover, manifest.video]) {
    if (file && !files.includes(relative(root, resolve(root, file))))
      throw new SourceError(file, "Preview asset is not a file");
  }
  const entry = resolve(root, manifest.entry);
  if (!within(root, entry) || !files.includes(relative(root, entry)))
    throw new SourceError(manifest.entry, "Game entry is not a file");
  return { root, manifest, files };
}

/** Copy the game and only the selected browser runtime. */
export async function copyGame({ root, files }: ExportContext, destination: string, adapterEntry: string) {
  await mkdir(destination, { recursive: true });
  for (const entry of files) {
    await cp(join(root, entry), join(destination, entry), {
      errorOnExist: true,
      force: false,
    });
  }
  const dist = join(sdkRoot, "dist"),
    sdk = join(destination, "_sdk");
  await cp(dist, sdk, {
    recursive: true,
    filter: (path) =>
      !["platforms", "cli", "src/companion", "src/binding.js"].includes(
        relative(dist, path).split(sep).join("/"),
      ) &&
      !path.endsWith(".map") &&
      !path.endsWith(".d.ts"),
  });
  await cp(join(dist, adapterEntry), join(sdk, adapterEntry));
  await writeFile(join(sdk, "src/binding.js"), binding(adapterEntry));
  await cp(join(sdkRoot, "LICENSE"), join(destination, "_sdk", "LICENSE"));
}

/**
 * Create a fresh output directory and remove partial copies on failure.
 *
 * @param source - Game source directory.
 * @param dest - New directory under an existing parent.
 * @param exporter - Destination-specific packaging implementation.
 * @returns Absolute output path.
 */
export async function output(source: string, dest: string, exporter: PlatformExporter) {
  const { root, manifest, files } = await validate(source).catch((error: Error) => {
    throw new Error(
      JSON.stringify({
        code: "INVALID_SOURCE",
        severity: "error",
        message: error.message,
        file: error instanceof SourceError ? error.file : "game.json",
      }),
    );
  });
  const target = resolve(dest);
  // Refuse overwrite and recursive source/output relationships, including symlinked parents.
  const parent = await realpath(dirname(target));
  const actual = join(parent, target.split(sep).at(-1)!);
  if (within(root, actual) || within(actual, root) || (await exists(actual)))
    throw new Error("Output must be a new directory outside the source");
  const context: ExportContext = { root, manifest, files, destination: actual, sdkRoot, stage: "source" };
  const check = async () => {
    const issues = await exporter.validate(context);
    if (issues.some((issue) => issue.severity === "error")) throw new Error(JSON.stringify(issues));
    for (const issue of issues) console.warn(JSON.stringify(issue));
  };
  await check();
  await mkdir(actual);
  try {
    await exporter.export(context);
    context.stage = "artifact";
    await check();
  } catch (error) {
    await rm(actual, { recursive: true, force: true });
    throw error;
  }
  return actual;
}

function binding(entry: string) {
  return 'export { createAdapter } from "../' + entry + '";\n';
}

/** Check declared resources and the actual browser distribution at their final paths. */
export async function validateLayout(
  context: ExportContext,
  exporter: PlatformExporter,
  gameDirectory = "",
  shellFiles: Record<string, string> = {},
): Promise<Diagnostic[]> {
  const { manifest, destination, root, stage } = context;
  const issues: Diagnostic[] = [];

  const game = stage === "source" ? root : join(destination, gameDirectory);
  async function requireFile(base: string, file: string) {
    const path = join(base, file);
    if (!within(base, path) || !(await lstat(path).catch(() => null))?.isFile())
      issues.push({ code: "MISSING_FILE", severity: "error", message: "Expected a regular file", file });
  }
  for (const file of manifestFiles(manifest)) await requireFile(game, file);
  if (stage === "source") {
    for (const [key, spec] of Object.entries(manifest.capabilities ?? {})) {
      if (exporter.capabilities.includes(key)) continue;
      issues.push({
        code: "UNSUPPORTED_CAPABILITY",
        severity: spec.required ? "error" : "warning",
        field: "capabilities." + key,
        message: spec.required ? "Required capability unavailable" : spec.fallback,
      });
    }
  } else {
    // The shell includes rendered metadata, so compare its generated content.
    for (const [file, content] of Object.entries(shellFiles)) {
      const path = join(destination, file);
      if (!(await lstat(path).catch(() => null))?.isFile() || (await readFile(path, "utf8")) !== content)
        issues.push({
          code: "INVALID_FILE",
          severity: "error",
          file,
          message: "Missing or modified player shell",
        });
    }
    const sdk = join(game, "_sdk");
    // Compare the finished package with the local inputs, including undeclared static files.
    // Neither first-party layout imposes an arbitrary download size limit.
    const expected = new Map<string, string>();
    for (const file of context.files) expected.set(join(game, file), join(root, file));
    const dist = join(context.sdkRoot, "dist");
    for (const file of await readdir(dist, { recursive: true, withFileTypes: true })) {
      const path = join(file.parentPath, file.name),
        name = relative(dist, path).split(sep).join("/");
      if (
        file.isFile() &&
        name.endsWith(".js") &&
        !name.startsWith("platforms/") &&
        !name.startsWith("cli/") &&
        !name.startsWith("src/companion/") &&
        name !== "src/binding.js"
      )
        expected.set(join(sdk, name), path);
    }
    expected.set(join(sdk, exporter.adapterEntry), join(dist, exporter.adapterEntry));
    expected.set(join(sdk, "LICENSE"), join(context.sdkRoot, "LICENSE"));
    for (const file of await readdir(destination, { recursive: true, withFileTypes: true })) {
      if (file.isDirectory()) continue;
      const path = join(file.parentPath, file.name);
      if (
        !file.isFile() ||
        (!expected.has(path) &&
          !Object.hasOwn(shellFiles, relative(destination, path)) &&
          path !== join(sdk, "src/binding.js"))
      )
        issues.push({
          code: "UNEXPECTED_FILE",
          severity: "error",
          file: relative(destination, path),
          message: "Unexpected package file or link",
        });
    }
    for (const [path, source] of expected) {
      const actual = await lstat(path).catch(() => null);
      if (!actual?.isFile() || actual.size !== (await stat(source)).size)
        issues.push({
          code: "INVALID_FILE",
          severity: "error",
          file: relative(destination, path),
          message: "Missing file or incorrect package size",
        });
    }
    if (
      (await readFile(join(sdk, "src/binding.js"), "utf8").catch(() => "")) !== binding(exporter.adapterEntry)
    )
      issues.push({
        code: "INVALID_BINDING",
        severity: "error",
        message: "Incorrect adapter binding",
        file: "_sdk/src/binding.js",
      });
    if (
      (await readFile(join(game, "game.json"), "utf8").catch(() => "")) !==
      (await readFile(join(root, "game.json"), "utf8"))
    )
      issues.push({
        code: "INVALID_MANIFEST",
        severity: "error",
        message: "Packaged manifest changed",
        file: "game.json",
      });
  }
  issues.push(...(await dependencies(game, manifest.entry, stage === "source")));
  return issues;
}
