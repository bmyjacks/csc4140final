#!/usr/bin/env bash
set -euo pipefail

vlm_dir="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
source "$vlm_dir/../cuda-runtime.sh"

work_dir="/opt/dlami/nvme/work"
model_path="/opt/dlami/nvme/models/Qwen4-35B-A3B-FP8"
venv="$work_dir/qwen4-venv"
# SGLang PR #55182 adds support for the official Qwen4 checkpoint config.
sglang_source="sglang @ git+https://github.com/sgl-project/sglang.git@a790f5cd1cd386e7e5297197d3b1366f32b56762#subdirectory=python"
export CUDA_VISIBLE_DEVICES=0
# Transformers writes the checkpoint's custom processor into its module cache.
export HF_HOME="$work_dir/hf-$(id -u)"
export UV_CACHE_DIR="$work_dir/uv-cache-$(id -u)"

if [[ ! -f "$model_path/config.json" ]]; then
	echo "Qwen4 weights not found at $model_path. Run bash infra/download-vlm.sh pull or download first." >&2
	exit 1
fi

mkdir -p "$work_dir"
cd -- "$work_dir"
if [[ ! -x "$venv/bin/python" ]]; then
	uv venv --python 3.12 "$venv"
fi

SGLANG_BUILD_RUST_EXTS=none uv pip install --python "$venv/bin/python" \
	--prerelease allow "$sglang_source"

# TileLang uses CUDA_HOME to select nvcc for Qwen4's sparse attention kernels.
cuda_dir="$venv"
if select_cuda_toolkit; then
	cuda_dir="$CUDA_HOME"
fi
if [[ ! -f "$cuda_dir/lib64/libcudart.so" ]]; then
	add_cuda_runtime_link \
		"$venv/lib/python3.12/site-packages/nvidia/cu13/lib/libcudart.so.13" \
		"$work_dir/qwen4-cuda-link"
fi

export PATH="$venv/bin:$PATH"
# Journal captions run one at a time. Bound both caches to share GPU 0.
exec "$venv/bin/sglang" serve \
	--model-path "$model_path" \
	--served-model-name Qwen/Qwen4-35B-A3B-FP8 \
	--enable-multimodal \
	--context-length 4096 \
	--max-running-requests 1 \
	--max-total-tokens 8192 \
	--max-mamba-cache-size 8 \
	--disable-prefill-cuda-graph \
	--cuda-graph-max-bs-decode 1 \
	--trust-remote-code \
	--default-chat-template-kwargs '{"enable_thinking": false}' \
	--host 127.0.0.1 --port 30003
