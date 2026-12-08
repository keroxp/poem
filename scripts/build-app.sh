#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/.."
source scripts/app-identity.sh

if [[ $# != 0 ]]; then
    printf 'Usage: %s\n' "$0" >&2
    exit 2
fi

# pnpm-lock.yaml が node_modules より新しい(依存が変わった後の取り込みなど)ときも入れ直す。
if [[ ! -x node_modules/.bin/vite || ! -f node_modules/@electron/packager/package.json || pnpm-lock.yaml -nt node_modules/.modules.yaml ]]; then pnpm install --frozen-lockfile >&2; fi

pnpm run --silent package "$app_name" "$bundle_id" "$worktree_id" "$branch" "$commit" "$dirty" "$icon_label"
