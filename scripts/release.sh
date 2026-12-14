#!/usr/bin/env bash
# Prepares a Jarbas release on the owner's machine: checks, version bump, gate, commit, then (asking before each one) push, tag, and
# GitHub Release. It never publishes to npm: it stops and prints the command. No token is read or stored.
# Usage: scripts/release.sh 0.1.1
set -euo pipefail

version="${1:-}"
[[ "$version" =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]] || { echo "Usage: scripts/release.sh X.Y.Z"; exit 1; }
tag="v$version"
cd "$(dirname "$0")/.."

fail() { echo "Stopped: $1"; exit 1; }
confirm() { read -r -p "$1 [y/N] " answer; [[ "$answer" == "y" ]] || fail "you answered no. Run the remaining steps by hand, or fix and start again."; }

# 1. The state a release starts from.
[[ "$(git branch --show-current)" == "main" ]] || fail "not on main."
[[ -z "$(git status --porcelain)" ]] || fail "the working tree is not clean."
git fetch --quiet --tags origin
[[ "$(git rev-parse HEAD)" == "$(git rev-parse origin/main)" ]] || fail "main is not equal to origin/main."
[[ -z "$(git tag --list "$tag")" ]] || fail "the tag $tag already exists."
current="$(node -p "require('./package.json').version")"
node -e "const [a,b]=process.argv.slice(1).map(v=>v.split('.').map(Number));const d=a.map((x,i)=>x-b[i]).find(x=>x!==0)??0;process.exit(d>0?0:1)" "$version" "$current" \
  || fail "$version is not higher than $current."

# 2. The provider library must be the latest one (the native CLIs change often).
corepack pnpm outdated @anthropic-ai/claude-agent-sdk >/dev/null \
  || fail "@anthropic-ai/claude-agent-sdk is not the latest. Upgrade it (exact pin), run the gate, commit, push, then start again."

# 3. Changelog and version.
today="$(date +%Y-%m-%d)"
node - "$version" "$today" <<'NODE'
const fs = require("node:fs");
const [version, today] = process.argv.slice(2);
const log = fs.readFileSync("CHANGELOG.md", "utf8");
const start = log.indexOf("## [Unreleased]\n");
if (start < 0) { console.error("Stopped: CHANGELOG.md has no [Unreleased] section."); process.exit(1); }
const bodyStart = start + "## [Unreleased]\n".length;
const next = log.indexOf("\n## [", bodyStart);
const body = log.slice(bodyStart, next < 0 ? log.length : next);
if (body.trim() === "") { console.error("Stopped: [Unreleased] is empty. Nothing to release."); process.exit(1); }
fs.writeFileSync("CHANGELOG.md", `${log.slice(0, bodyStart)}\n## [${version}] - ${today}\n${log.slice(bodyStart)}`);
fs.writeFileSync("release-notes.tmp", `${body.trim()}\n`);
const replaceOnce = (file, from, to) => {
  const text = fs.readFileSync(file, "utf8");
  if (!from.test(text)) { console.error(`Stopped: no version found in ${file}.`); process.exit(1); }
  fs.writeFileSync(file, text.replace(from, to));
};
replaceOnce("package.json", /"version": "[^"]+"/, `"version": "${version}"`);
replaceOnce("src/version.ts", /JARBAS_VERSION = "[^"]+"/, `JARBAS_VERSION = "${version}"`);
NODE
notes="$(mktemp)"
mv release-notes.tmp "$notes"

# 4. The gate, then the release commit.
corepack pnpm check
[[ "$(node dist/bin/jarbas.js --version)" == "$version" ]] || fail "the built CLI does not report $version."
git add CHANGELOG.md package.json src/version.ts
git commit --quiet -m "Release $version"
echo "Committed: Release $version"

# 5. Outward steps, one question each.
confirm "Push main to GitHub?"
git push origin main
echo "Waiting for CI on the release commit..."
sha="$(git rev-parse HEAD)"
run=""
for _ in $(seq 1 30); do
  run="$(gh run list --workflow ci.yml --commit "$sha" --limit 1 --json databaseId --jq '.[0].databaseId // empty')"
  [[ -n "$run" ]] && break
  sleep 5
done
[[ -n "$run" ]] || fail "no CI run found for the release commit. Check GitHub, then tag by hand."
gh run watch "$run" --exit-status >/dev/null || fail "CI failed. Fix it with a new commit; do not tag."

confirm "CI is green. Create and push the tag $tag? It can never be moved afterwards."
git tag "$tag"
git push origin "$tag"

confirm "Create the GitHub Release for $tag?"
gh release create "$tag" --title "Jarbas $version" --notes-file "$notes" --verify-tag
rm -f "$notes"

cat <<EOF

Done up to here. Publishing is yours (npm publish refuses unless the tree is clean and HEAD is $tag):

  npm whoami
  npm publish
  npm view jarbas version
EOF
