#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/.."
source scripts/app-identity.sh

restart=false
background=false
electron=false
for argument in "$@"; do
    case "$argument" in
        --restart) restart=true ;;
        --background) background=true ;;
        --electron) electron=true ;;
        *) printf 'Usage: %s [--restart] [--background] [--electron]\n' "$0" >&2; exit 2 ;;
    esac
done

if [[ "$electron" == true ]]; then source scripts/electron-identity.sh; fi

launch_action=activate
if [[ "$background" == true ]]; then launch_action=check; fi
action="$launch_action"
if [[ "$restart" == true ]]; then action=quit; fi

result="$(swift scripts/RunningApp.swift "$action" "$bundle" "$bundle_id")"
if [[ "$result" == activated || "$result" == running ]]; then
    printf '%s\n' "$bundle"
    exit 0
fi
if [[ "$electron" == true ]]; then
    scripts/build-app.sh --electron
else
    scripts/build-app.sh
fi
result="$(swift scripts/RunningApp.swift "$launch_action" "$bundle" "$bundle_id")"
if [[ "$result" != activated && "$result" != running ]]; then
    if [[ "$background" == true ]]; then
        if [[ "$electron" == true ]]; then
            open -g -n "$bundle" --args --background
        else
            open -g -n "$bundle"
        fi
    else
        open -n "$bundle"
    fi
fi
