# Use the current worktree identity and a separate bundle from the Swift edition.
app_name="${app_name/Narrative/Narrative Electron}"
bundle_id="$bundle_id.electron"
arch="$(node -p process.arch)"
bundle="$root/.build/electron/$app_name-darwin-$arch/$app_name.app"
