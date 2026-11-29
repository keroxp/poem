#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/.."
source scripts/app-identity.sh

if [[ $# != 0 ]]; then
    printf 'Usage: %s\n' "$0" >&2
    exit 2
fi

if [[ ! -x web-editor/node_modules/.bin/vite ]]; then npm --prefix web-editor ci >&2; fi
if [[ ! -f desktop/node_modules/@electron/packager/package.json ]]; then npm --prefix desktop ci >&2; fi

npm --prefix desktop run --silent package -- "$app_name" "$bundle_id" "$worktree_id" "$branch" "$commit" "$dirty" "$icon_label"
