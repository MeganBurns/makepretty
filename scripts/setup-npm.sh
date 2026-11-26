#!/usr/bin/env bash
# Install exactly the npm version named in package.json "packageManager".
# That field is the single source of truth: the dev container and every CI job call this script.
set -euo pipefail
cd "$(dirname "$0")/.."

spec="$(node -p "require('./package.json').packageManager")"
if [[ ! "$spec" =~ ^npm@[0-9]+\.[0-9]+\.[0-9]+$ ]]; then
  echo "package.json packageManager must be npm@X.Y.Z, got: $spec" >&2
  exit 1
fi

if [[ "$(npm --version)" != "${spec#npm@}" ]]; then
  npm install -g "$spec"
fi
npm --version
