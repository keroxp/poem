# Sourced by the build and launch scripts after changing to the repository root.
root="$(pwd -P)"
branch="$(git symbolic-ref --quiet --short HEAD || printf 'detached HEAD')"
commit="$(git rev-parse --short=12 HEAD)"
git_dir="$(git rev-parse --path-format=absolute --git-dir)"
git_common_dir="$(git rev-parse --path-format=absolute --git-common-dir)"
dirty=false
if [[ -n "$(git status --porcelain)" ]]; then dirty=true; fi

bundle_id=local.narrative.prototype
app_name=Narrative
worktree_id=
icon_label=
if [[ "$git_dir" != "$git_common_dir" || "$branch" != main ]]; then
    worktree_id="$(printf '%s' "$root" | shasum -a 256 | cut -c1-16)"
    label="${root##*/}"
    primary_dir="${git_common_dir%/*}"
    if [[ "$label" == "${primary_dir##*/}" && "$git_dir" != "$git_common_dir" ]]; then
        parent="${root%/*}"
        label="${parent##*/}"
    fi
    label="$(printf '%s' "$label" | LC_ALL=C tr -cs '[:alnum:]_-' '-' | cut -c1-40)"
    app_name="Narrative — ${label:-WT} [${worktree_id:0:4}]"
    bundle_id="$bundle_id.wt-$worktree_id"
    icon_label="$(printf '%s' "${label:0:2}${worktree_id:0:2}" | tr '[:lower:]' '[:upper:]')"
fi
bundle="$root/.build/$app_name.app"
