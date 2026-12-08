#!/bin/bash
# ブラウザ版(web-editor の開発サーバー)を、ワークツリーごとに固定したポートで起動する。
# localStorage はオリジン(ポート)ごとに分かれるため、ポートを固定してワークツリーごとのデータを保つ。
#   --url            URL を表示して終了する
#   --launch-config  内蔵ブラウザ用の .claude/launch.json を書き出し、URL を表示して終了する
set -euo pipefail
cd "$(dirname "$0")/.."
source scripts/app-identity.sh

if [[ -z "$worktree_id" ]]; then
    port=4173
else
    port=$((20000 + 16#${worktree_id:0:4} % 10000))
fi
# 内蔵ブラウザが開く localhost に合わせる(127.0.0.1 とは localStorage が別になる)。
url="http://localhost:$port/"

mode=serve
for argument in "$@"; do
    case "$argument" in
        --url) mode=url ;;
        --launch-config) mode=launch-config ;;
        *) printf 'Usage: %s [--url | --launch-config]\n' "$0" >&2; exit 2 ;;
    esac
done

case "$mode" in
    url)
        printf '%s\n' "$url"
        exit 0
        ;;
    launch-config)
        mkdir -p .claude
        cat > .claude/launch.json <<EOF
{
  "version": "0.0.1",
  "configurations": [
    {
      "name": "web",
      "runtimeExecutable": "$root/scripts/run-web.sh",
      "runtimeArgs": [],
      "port": $port
    }
  ]
}
EOF
        printf '%s\n' "$url"
        exit 0
        ;;
esac

# pnpm-lock.yaml が node_modules より新しい(依存が変わった後の取り込みなど)ときも入れ直す。
if [[ ! -x node_modules/.bin/vite || pnpm-lock.yaml -nt node_modules/.modules.yaml ]]; then pnpm install --frozen-lockfile; fi
printf 'Branch: %s  URL: %s\n' "$branch" "$url"
exec pnpm run web --port "$port" --strictPort
