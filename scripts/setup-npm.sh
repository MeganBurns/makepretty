#!/usr/bin/env bash
# Install exactly the npm version named in package.json "packageManager", checked against the
# sha512 hash written there (corepack's "npm@X.Y.Z+sha512.<hex>" format). That field is the single
# source of truth: the dev container and every CI job call this script. The tarball is downloaded
# from the npm registry, its hash is checked before anything is installed, and it is installed from
# the local file: npm bundles its own dependencies, so nothing else is fetched. Bump steps:
# docs/runbook.md "Bumping npm".
set -euo pipefail
cd "$(dirname "$0")/.."

spec="$(node -p "require('./package.json').packageManager")"
if [[ ! "$spec" =~ ^npm@([0-9]+\.[0-9]+\.[0-9]+)\+sha512\.([0-9a-f]{128})$ ]]; then
  echo "package.json packageManager must be npm@X.Y.Z+sha512.<128 hex digits>, got: $spec" >&2
  exit 1
fi
version="${BASH_REMATCH[1]}"
expected="${BASH_REMATCH[2]}"

if [[ "$(npm --version)" != "$version" ]]; then
  dir="$(mktemp -d)"
  trap 'rm -rf "$dir"' EXIT
  tarball="$dir/npm-$version.tgz"
  # Node's own fetch (HTTPS only, no curl needed: CI's Playwright container runs this too).
  node -e '
    const [url, out] = process.argv.slice(1);
    fetch(url).then(async (res) => {
      if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
      require("node:fs").writeFileSync(out, Buffer.from(await res.arrayBuffer()));
    }).catch((err) => { console.error(err.message); process.exit(1); });
  ' "https://registry.npmjs.org/npm/-/npm-$version.tgz" "$tarball"
  actual="$(sha512sum "$tarball" | cut -d' ' -f1)"
  if [[ "$actual" != "$expected" ]]; then
    echo "npm $version tarball sha512 mismatch: expected $expected, got $actual" >&2
    exit 1
  fi
  npm install --global --no-audit --no-fund "$tarball"
fi
npm --version
