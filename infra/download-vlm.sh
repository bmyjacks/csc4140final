#!/usr/bin/env bash
set -euo pipefail

MODEL_NAME="Qwen/Qwen4-35B-A3B-FP8"
MODEL_BASENAME="${MODEL_NAME##*/}"
MODEL_DIR="${MODEL_DIR:-/root/autodl-tmp/models}"
ARCHIVE_DIR="${ARCHIVE_DIR-/root/autodl-fs}"
TARGET="${MODEL_DIR}/${MODEL_BASENAME}"
ARCHIVE="${ARCHIVE_DIR}/${MODEL_BASENAME}.tar"

if [ -n "$ARCHIVE_DIR" ] && [ -f "$ARCHIVE" ]; then
  mkdir -p "$MODEL_DIR"
  tar -xf "$ARCHIVE" -C "$MODEL_DIR"
  if [ ! -f "$TARGET/config.json" ]; then
    echo "Expected ${MODEL_BASENAME}/config.json at the root of $ARCHIVE" >&2
    exit 1
    fi
  echo "Ready: $TARGET"
  exit 0
fi

export HF_HOME="${HF_HOME:-/root/autodl-tmp/hf}"
export UV_CACHE_DIR="${UV_CACHE_DIR:-/root/autodl-tmp/uv-cache}"
export HF_ENDPOINT=https://hf-mirror.com

uvx --from huggingface-hub hf download "$MODEL_NAME" \
  --local-dir "$TARGET"

echo "Ready: $TARGET"
