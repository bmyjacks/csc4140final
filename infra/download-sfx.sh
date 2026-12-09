#!/usr/bin/env bash

download_sfx() (
  export HF_HOME="${HF_HOME:-/opt/dlami/nvme/hf}"
  export UV_CACHE_DIR="${UV_CACHE_DIR:-/opt/dlami/nvme/uv-cache}"
  # Keep the model cache under HF_HOME so it can move to another machine.
  export HF_HUB_CACHE="$HF_HOME/hub"
  export HF_TOKEN=""

  uvx --from huggingface-hub hf download stabilityai/stable-audio-3-small-sfx || return
  uvx --from huggingface-hub hf download google/t5gemma-b-b-ul2
)

pull_sfx() {
  local bucket="csc4140-045787334109-ap-south-1-an"
  local filename=hf.tar
  local data_dir=/opt/dlami/nvme
  local archive="$data_dir/$filename"

  s5cmd cp --show-progress "s3://$bucket/$filename" "$archive" &&
    tar -xf "$archive" -C "$data_dir"
}

if [[ "${BASH_SOURCE[0]}" == "$0" ]]; then
  set -euo pipefail

  if [[ $# -eq 1 ]]; then
    case "$1" in
      download) download_sfx; exit ;;
      pull) pull_sfx; exit ;;
    esac
  fi

  echo "Usage: ${0##*/} {download|pull}" >&2
  exit 2
fi
