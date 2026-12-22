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
cp -R ../starter/. .
"$cli" validate
"$cli" build
test -s ../demo.html
"$cli" build --platform web
"$cli" build --platform gamebudgie
test -s ../demo-site/player.js
test -s ../demo-gamebudgie.zip
test ! -e ../demo-site/game/_sdk/cli
