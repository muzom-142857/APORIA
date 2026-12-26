#!/bin/sh
# Use the same pinned browser as Playwright on hosts without its native dependencies.
set -eu
cd "$(dirname "$0")/.."
mkdir -p test-results
exec docker run --rm --init --network none --shm-size 1g -w /work \
  -v "$PWD/node_modules:/work/node_modules:ro" -v "$PWD/apps:/work/apps:ro" \
  -v "$PWD/packages:/work/packages:ro" -v "$PWD/tests:/work/tests:ro" \
  -v "$PWD/playwright.config.ts:/work/playwright.config.ts:ro" -v "$PWD/package.json:/work/package.json:ro" \
  -v "$PWD/test-results:/work/test-results" \
  mcr.microsoft.com/playwright:v1.56.1-noble@sha256:f1e7e01021efd65dd1a2c56064be399f3e4de00fd021ac561325f2bfbb2b837a \
  node node_modules/@playwright/test/cli.js test "$@"
