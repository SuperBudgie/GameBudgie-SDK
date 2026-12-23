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
