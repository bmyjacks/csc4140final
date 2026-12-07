#!/usr/bin/env bash
set -euo pipefail

ARCHIVE_DIR="${ARCHIVE_DIR:-/root/autodl-fs}"
INSTALL_DIR="${INSTALL_DIR:-/usr/local/bin}"
ARCHIVE="$ARCHIVE_DIR/zellij-no-web-x86_64-unknown-linux-gnu.tar.gz"

if [ ! -f "$ARCHIVE" ]; then
  printf 'Zellij archive not found: %s\n' "$ARCHIVE" >&2
  exit 1
fi

mkdir -p "$INSTALL_DIR"
tmp_dir=$(mktemp -d "$INSTALL_DIR/.zellij.XXXXXXXX")
trap 'rm -rf -- "$tmp_dir"' EXIT

tar -xzf "$ARCHIVE" -C "$tmp_dir" zellij
chmod 0755 "$tmp_dir/zellij"
mv -f "$tmp_dir/zellij" "$INSTALL_DIR/zellij"

printf 'Installed: %s\n' "$INSTALL_DIR/zellij"
