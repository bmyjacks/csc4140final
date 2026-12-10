#!/usr/bin/env bash
set -euo pipefail

export CUDA_VISIBLE_DEVICES=0
export SGLANG_LINGBOT_ENABLE_INTERACTIVE_KV_WINDOW=true

mkdir -p /opt/dlami/nvme/work
cd /opt/dlami/nvme/work

exec sglang serve \
	--model-path /opt/dlami/nvme/models/lingbot-world-v2-14b-causal-fast-diffusers \
	--pipeline-class-name LingBotWorldCausalDMDPipeline \
	--num-gpus 1 \
	--dit-precision bf16 \
	--text-encoder-precisions bf16 \
	--vae-precision bf16 \
	--dit-cpu-offload false \
	--text-encoder-cpu-offload false \
	--vae-cpu-offload false \
	--port 30000
