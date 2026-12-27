import { createServer } from "node:http";
import { execFileSync, spawn } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile, glob } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

// Serve the actual npm pack artifact under its real version before publication.
// Only the SDK scope is redirected; dependencies use the normal npm registry.
const directory = await mkdtemp(join(tmpdir(), "gb-registry-"));
const pkg = JSON.parse(await readFile("package.json", "utf8"));
const [packed] = JSON.parse(
  execFileSync("npm", ["pack", "--ignore-scripts", "--json", "--pack-destination", directory], {
    encoding: "utf8",
  }),
);
const tarball = await readFile(join(directory, packed.filename));
const server = createServer((request, response) => {
  const path = decodeURIComponent(new URL(request.url, "http://localhost").pathname);
  if (path === "/" + pkg.name) {
    const url = "http://127.0.0.1:" + server.address().port;
    const version = {
      ...pkg,
      dist: { tarball: url + "/sdk.tgz", integrity: packed.integrity, shasum: packed.shasum },
    };
    response.setHeader("Content-Type", "application/json");
    response.end(
      JSON.stringify({
        name: pkg.name,
        "dist-tags": { latest: pkg.version },
        versions: { [pkg.version]: version },
      }),
    );
  } else if (path === "/sdk.tgz") {
    response.setHeader("Content-Type", "application/octet-stream");
    response.end(tarball);
  } else {
    response.writeHead(404).end();
  }
});
try {
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const config = join(directory, "npmrc");
  await writeFile(config, "@gamebudgie:registry=http://127.0.0.1:" + server.address().port + "/\n");
  const [command, ...rawArgs] = process.argv.slice(2);
  const args = [];
  for (const arg of rawArgs) {
    if (arg.includes("*")) {
      for await (const path of glob(arg)) args.push(path);
    } else args.push(arg);
  }
  const env = Object.fromEntries(
    Object.entries(process.env).filter(
      ([key]) =>
        key.toLowerCase() !== "npm_config_userconfig" && key.toLowerCase() !== "npm_config_fetch_retries",
    ),
  );
  env.npm_config_userconfig = config;
  env.npm_config_fetch_retries = "0";
  const child = spawn(command, args, {
    stdio: "inherit",
    env,
  });
  process.exitCode = await new Promise((resolve, reject) => {
    child.once("error", reject);
    child.once("exit", (code) => resolve(code ?? 1));
  });
} finally {
  server.close();
  await rm(directory, { recursive: true, force: true });
}
