#!/usr/bin/env bash
set -euo pipefail

lingbot_dir="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
source "$lingbot_dir/../cuda-runtime.sh"

export CUDA_VISIBLE_DEVICES=0
export SGLANG_LINGBOT_ENABLE_INTERACTIVE_KV_WINDOW=true

work_dir="/opt/dlami/nvme/work"

if select_cuda_toolkit && [[ "$CUDA_HOME" == /opt/pytorch/cuda && ! -f "$CUDA_HOME/lib64/libcudart.so" ]]; then
	# FlashInfer and SGLang's JIT linker both look for libcudart.so.
	for cudart in \
		"$CUDA_HOME"/lib64/libcudart.so.13 \
		"$CUDA_HOME"/lib/libcudart.so{,.13} \
		"$CUDA_HOME"/targets/*/lib/libcudart.so{,.13} \
		/opt/pytorch/lib/python*/site-packages/nvidia/cu13/lib/libcudart.so.13 \
		/opt/dlami/nvme/csc4140-venv/lib/python*/site-packages/nvidia/cu13/lib/libcudart.so.13; do
		if [[ -f "$cudart" ]]; then
			add_cuda_runtime_link "$cudart" "$work_dir/flashinfer-link"
			break
		fi
	done
fi

mkdir -p "$work_dir"
cd -- "$work_dir"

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
