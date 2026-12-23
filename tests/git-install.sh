#!/usr/bin/env bash
set -euo pipefail

# Only committed files are available to npm. The checkout's dist cannot mask a missing prepare step.
source_dir="$(git rev-parse --show-toplevel)"
revision="$(git rev-parse HEAD)"
consumer="$(mktemp -d)"
trap 'rm -rf "$consumer"' EXIT
# Install into a standalone Git game so the build also encounters its own node_modules.
mkdir "$consumer/demo"
cd "$consumer/demo"
git init -q
printf '%s\n' '{"name":"sdk-consumer","private":true}' > package.json
npm install --no-audit --no-fund "git+file://$source_dir#$revision"
cli=./node_modules/.bin/gamebudgie
test -s node_modules/@gamebudgie/sdk/dist/index.js
"$cli" create demo ../starter
# The new game must install and run without the parent CLI or its dependencies.
cd ../starter
git init -q
npm ci --no-audit --no-fund
npm run validate
npm run build
test -s ../starter.html
npm run build -- --platform web
npm run build -- --platform gamebudgie
test -s ../starter-site/player.js
test -s ../starter-gamebudgie.zip
test ! -e ../starter-site/game/_sdk/cli
test ! -e ../starter-site/game/package.json
test ! -e ../starter-site/game/package-lock.json

# A game created by the installed CLI must produce another independent game.
npm exec -- gamebudgie create another ../another
cd ../another
test -f package.json
test -f package-lock.json
test -f .gitignore
npm ci --no-audit --no-fund
npm run validate
npm run build
test -s ../another.html
# Confirm that each generation keeps the same exact baseline.
node --input-type=module <<'JS'
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const read = (path) => JSON.parse(readFileSync(path, "utf8"));
const dependency = "@gamebudgie/sdk";
const first = read("../starter/package.json").devDependencies[dependency];
const second = read("package.json").devDependencies[dependency];
const lock = read("package-lock.json");
assert.match(first, /#[a-f0-9]{40}$/);
assert.equal(second, first);
assert.equal(lock.packages[""].devDependencies[dependency], second);
assert.equal(lock.packages["node_modules/" + dependency].resolved.split("#")[1], second.split("#")[1]);
JS
