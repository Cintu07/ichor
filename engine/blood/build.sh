#!/bin/sh
# builds ichor.wasm with blood, checks it against the js engine, then switches the page over.
# needs: blood 0.0.22 (https://github.com/anomalyco/blood), clang 16+, wasm-ld, node.
set -eu
cd "$(dirname "$0")"
blood pkg lock
blood test
blood build ichor.root --emit cdylib --target wasm32-unknown-unknown -o ichor.wasm
cd ../..
node test/wasm-check.mjs engine/blood/ichor.wasm
grep -q 'name="ichor-engine"' index.html || sed -i.bak 's|<link rel="manifest"|<meta name="ichor-engine" content="blood">\n&|' index.html
rm -f index.html.bak
echo "done. the page now runs on blood. delete the ichor-engine meta tag to go back."
