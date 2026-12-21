#!/usr/bin/env bash
set -euo pipefail

# Only committed files are available to npm. The checkout's dist cannot mask a missing prepare step.
source_dir="$(git rev-parse --show-toplevel)"
revision="$(git rev-parse HEAD)"
consumer="$(mktemp -d)"
trap 'rm -rf "$consumer"' EXIT
cd "$consumer"
printf '%s\n' '{"name":"sdk-consumer","private":true}' > package.json
npm install --no-audit --no-fund "git+file://$source_dir#$revision"
cli=./node_modules/.bin/gamebudgie
test -s node_modules/@gamebudgie/sdk/dist/index.js
"$cli" create demo games/demo
"$cli" validate games/demo
"$cli" build --root games/demo
test -s games/demo.html
