import { readdir } from "node:fs/promises";
import { join } from "node:path";

const ignoredNames = new Set([
  ".git",
  ".github",
  ".gitignore",
  ".ds_store",
  ".npmrc",
  "node_modules",
  "package.json",
  "package-lock.json",
  "npm-shrinkwrap.json",
  "yarn.lock",
  "pnpm-lock.yaml",
  "bun.lock",
  "bun.lockb",
]);

/** Match whole path segments before traversing directories or following dependency references. */
export function ignoredSourcePath(path: string): boolean {
  return path
    .toLowerCase()
    .split(/[\\/]/)
    .some((name) => ignoredNames.has(name) || name.startsWith(".env"));
}

/** Associate a validation error with the offending project-relative path. */
export class SourceError extends Error {
  /** Record the source path for structured CLI diagnostics. */
  constructor(
    readonly file: string,
    message: string,
  ) {
    super(message + ": " + file);
  }
}

/**
 * Collect the files shared by source validation, copying and artifact verification.
 * Ignored subtrees are never opened, even when they contain links or nested projects.
 *
 * @param root - Canonical project directory.
 * @returns Paths relative to the project root.
 */
export async function sourceFiles(root: string): Promise<string[]> {
  const files: string[] = [];
  async function visit(directory: string) {
    for (const entry of await readdir(join(root, directory), { withFileTypes: true })) {
      if (ignoredSourcePath(entry.name)) continue;
      const file = join(directory, entry.name);
      if (entry.name.toLowerCase() === "_sdk") throw new SourceError(file, "Reserved path in game source");
      if (entry.isDirectory()) await visit(file);
      else if (entry.isFile()) files.push(file);
      else throw new SourceError(file, "Unsupported file");
    }
  }
  await visit("");
  return files;
}
