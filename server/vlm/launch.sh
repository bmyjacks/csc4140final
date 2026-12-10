#!/usr/bin/env bash
set -euo pipefail

work_dir="/opt/dlami/nvme/work"
model_path="/opt/dlami/nvme/models/Qwen4-35B-A3B-FP8"
export CUDA_VISIBLE_DEVICES=2
export HF_HOME="/opt/dlami/nvme/hf"

if [[ ! -f "$model_path/config.json" ]]; then
	echo "Qwen4 weights not found at $model_path. Run bash infra/download-vlm.sh pull or download first." >&2
	exit 1
fi

mkdir -p "$work_dir"
cd -- "$work_dir"
exec sglang serve \
	--model-path "$model_path" \
	--served-model-name Qwen/Qwen4-35B-A3B-FP8 \
	--enable-multimodal \
	--trust-remote-code \
	--reasoning-parser qwen4 \
	--default-chat-template-kwargs '{"enable_thinking": false}' \
	--host 127.0.0.1 --port 30001
