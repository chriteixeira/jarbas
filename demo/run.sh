#!/bin/sh
# Starts Jarbas inside the invented demo home, with a scrubbed environment.
DEMO_DIR="$(cd "$(dirname "$0")" && pwd)"
REPO_DIR="$(dirname "$DEMO_DIR")"
HOME_DIR="$DEMO_DIR/.home"
[ -d "$HOME_DIR" ] || node "$DEMO_DIR/setup.mjs" || exit 1
NODE="$(command -v node)"
cd "$HOME_DIR" || exit 1
exec env -i HOME="$HOME_DIR" PATH="$HOME_DIR/bin:/usr/bin:/bin" TERM="${TERM:-xterm-256color}" COLORTERM=truecolor LANG=en_US.UTF-8 \
  "$NODE" "$REPO_DIR/dist/bin/jarbas.js" --global "$@"
