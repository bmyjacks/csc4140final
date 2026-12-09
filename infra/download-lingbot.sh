#!/usr/bin/env bash

download_models() (
  local model_name=lingbot-world-v2-14b-causal-fast-diffusers
  local model_dir=/opt/dlami/nvme/models
  local target="$model_dir/$model_name"
  local transformer_dir="$target/transformer"
  export HF_HOME=/opt/dlami/nvme/hf
  export UV_CACHE_DIR=/opt/dlami/nvme/uv-cache

  # 1. Shared assets (T5, VAE, tokenizer, scheduler, configs) without 14B DiT shards
  uvx --from huggingface-hub hf download "robbyant/$model_name" \
    --local-dir "$target" \
    --exclude "transformer/*.safetensors" || return

  # 2. 1.3B DiT shards + weight index
  uvx --from huggingface-hub hf download robbyant/lingbot-world-v2-1.3b-causal-fast \
    --local-dir "$transformer_dir" \
    --include "model-*.safetensors" \
    --include "model.safetensors.index.json" || return

  # 3. Point Diffusers index to 1.3B shards and patch config.json
  mv -f "$transformer_dir/model.safetensors.index.json" \
        "$transformer_dir/diffusion_pytorch_model.safetensors.index.json" || return

  uv run --no-project --managed-python - "$transformer_dir/config.json" <<'EOF' || return
import json, sys
p = sys.argv[1]
with open(p) as f:
    cfg = json.load(f)
cfg.update(num_layers=30, num_attention_heads=12, ffn_dim=8960)
with open(p, "w") as f:
    json.dump(cfg, f, indent=2)
EOF

  echo "Ready: $target"
)

pull_models() {
  local bucket="csc4140-045787334109-ap-south-1-an"
  local filename=lingbot-world-v2-14b-causal-fast-diffusers.tar
  local model_dir=/opt/dlami/nvme/models
  local archive="$model_dir/$filename"

  mkdir -p "$model_dir" &&
    s5cmd cp --show-progress "s3://$bucket/$filename" "$archive" &&
    tar -xf "$archive" -C "$model_dir" &&
    echo "Ready: $model_dir/${filename%.tar}"
}

if [[ "${BASH_SOURCE[0]}" == "$0" ]]; then
  set -euo pipefail

  if [[ $# -eq 1 ]]; then
    case "$1" in
      download) download_models; exit ;;
      pull) pull_models; exit ;;
    esac
  fi

  echo "Usage: ${0##*/} {download|pull}" >&2
  exit 2
fi
