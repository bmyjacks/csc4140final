#!/usr/bin/env bash
set -euo pipefail

MODEL_NAME="Qwen/Qwen4-35B-A3B-FP8"
MODEL_DIR="${MODEL_DIR:-/root/autodl-tmp/models}"
ARCHIVE_DIR="${ARCHIVE_DIR-/root/autodl-fs}"
TARGET="${MODEL_DIR}/${MODEL_NAME}"
ARCHIVE="${ARCHIVE_DIR}/${MODEL_NAME}.tar"

if [ -n "$ARCHIVE_DIR" ] && [ -f "$ARCHIVE" ]; then
  mkdir -p "$MODEL_DIR"
  tar -xf "$ARCHIVE" -C "$MODEL_DIR"
  echo "Ready: $TARGET"
  exit 0
fi

if [ -f /etc/network_turbo ]; then
  source /etc/network_turbo
fi

export HF_HOME="${HF_HOME:-/root/autodl-tmp/hf}"
export UV_CACHE_DIR="${UV_CACHE_DIR:-/root/autodl-tmp/uv-cache}"
export HF_TOKEN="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"

uvx --from huggingface-hub hf download "$MODEL_NAME" \
  --local-dir "$TARGET"

echo "Ready: $TARGET"
