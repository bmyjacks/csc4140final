#!/usr/bin/env bash

download_vlm() (
  local model_name="Qwen/Qwen4-35B-A3B-FP8"
  local model_dir=/opt/dlami/nvme/models
  local target="$model_dir/${model_name##*/}"
  export HF_HOME=/opt/dlami/nvme/hf
  export UV_CACHE_DIR=/opt/dlami/nvme/uv-cache
  export HF_TOKEN=""

  uvx --from huggingface-hub hf download "$model_name" \
    --local-dir "$target" || return
  echo "Ready: $target"
)

pull_vlm() {
  local bucket="csc4140-045787334109-ap-south-1-an"
  local model_name=Qwen4-35B-A3B-FP8
  local model_dir=/opt/dlami/nvme/models
  local target="$model_dir/$model_name"

  aws s3 sync "s3://$bucket/models/$model_name/" "$target/" || return
  if [[ ! -f "$target/config.json" ]]; then
    echo "Expected $target/config.json after sync" >&2
    return 1
  fi
  echo "Ready: $target"
}

if [[ "${BASH_SOURCE[0]}" == "$0" ]]; then
  set -euo pipefail

  if [[ $# -eq 1 ]]; then
    case "$1" in
      download) download_vlm; exit ;;
      pull) pull_vlm; exit ;;
    esac
  fi

  echo "Usage: ${0##*/} {download|pull}" >&2
  exit 2
fi
