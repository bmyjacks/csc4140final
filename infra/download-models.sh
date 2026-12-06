#!/usr/bin/env bash
set -euo pipefail

TARGET="${MODEL_DIR}/lingbot-world-v2-14b-causal-fast-diffusers"
TRANSFORMER_DIR="$TARGET/transformer"

if [ -f /etc/network_turbo ]; then
  source /etc/network_turbo
fi
export HF_HOME="${HF_HOME}"

# 1. Shared assets (T5, VAE, tokenizer, scheduler, configs) without 14B DiT shards
uvx --from huggingface-hub hf download robbyant/lingbot-world-v2-14b-causal-fast-diffusers \
  --local-dir "$TARGET" \
  --exclude "transformer/*.safetensors"

# 2. 1.3B DiT shards + weight index
uvx --from huggingface-hub hf download robbyant/lingbot-world-v2-1.3b-causal-fast \
  --local-dir "$TRANSFORMER_DIR" \
  --include "model-*.safetensors" \
  --include "model.safetensors.index.json"

# 3. Point Diffusers index to 1.3B shards and patch config.json
mv -f "$TRANSFORMER_DIR/model.safetensors.index.json" \
      "$TRANSFORMER_DIR/diffusion_pytorch_model.safetensors.index.json"

uv run --no-project --managed-python - "$TRANSFORMER_DIR/config.json" <<'EOF'
import json, sys
p = sys.argv[1]
with open(p) as f:
    cfg = json.load(f)
cfg.update(num_layers=30, num_attention_heads=12, ffn_dim=8960)
with open(p, "w") as f:
    json.dump(cfg, f, indent=2)
EOF

echo "Ready: $TARGET"
