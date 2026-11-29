#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/.."
source scripts/app-identity.sh

restart=false
background=false
for argument in "$@"; do
    case "$argument" in
        --restart) restart=true ;;
        --background) background=true ;;
        *) printf 'Usage: %s [--restart] [--background]\n' "$0" >&2; exit 2 ;;
    esac
done

launch_action=activate
if [[ "$background" == true ]]; then launch_action=check; fi
action="$launch_action"
if [[ "$restart" == true ]]; then action=quit; fi

result="$(scripts/macos-tools.sh "$action" "$bundle" "$bundle_id")"
if [[ "$result" == activated || "$result" == running ]]; then
    printf '%s\n' "$bundle"
    exit 0
fi

scripts/build-app.sh
result="$(scripts/macos-tools.sh "$launch_action" "$bundle" "$bundle_id")"
if [[ "$result" != activated && "$result" != running ]]; then
    if [[ "$background" == true ]]; then
        open -g -n "$bundle" --args --background
    else
        open -n "$bundle"
    fi
fi
