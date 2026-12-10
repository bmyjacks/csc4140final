#!/usr/bin/env bash
set -euo pipefail

export CUDA_VISIBLE_DEVICES=0
export SGLANG_LINGBOT_ENABLE_INTERACTIVE_KV_WINDOW=true

work_dir="/opt/dlami/nvme/work"

# PyTorch DLAMIs can bundle CUDA outside /usr/local.
for cuda_dir in /opt/pytorch/cuda /usr/local/cuda /usr/local/cuda-13.2; do
	if [[ -x "$cuda_dir/bin/nvcc" && -f "$cuda_dir/include/cuda_runtime_api.h" ]]; then
		export CUDA_HOME="$cuda_dir"
		export FLASHINFER_NVCC="$cuda_dir/bin/nvcc"
		echo "Using CUDA Toolkit at $CUDA_HOME for FlashInfer"
		break
	fi
done

if [[ "$cuda_dir" == /opt/pytorch/cuda && ! -f "$cuda_dir/lib64/libcudart.so" ]]; then
	# FlashInfer and SGLang's JIT linker both look for libcudart.so.
	link_dir="$work_dir/flashinfer-link"
	for cudart in \
		"$cuda_dir"/lib64/libcudart.so.13 \
		"$cuda_dir"/lib/libcudart.so{,.13} \
		"$cuda_dir"/targets/*/lib/libcudart.so{,.13} \
		/opt/pytorch/lib/python*/site-packages/nvidia/cu13/lib/libcudart.so.13 \
		/opt/dlami/nvme/csc4140-venv/lib/python*/site-packages/nvidia/cu13/lib/libcudart.so.13; do
		if [[ -f "$cudart" ]]; then
			mkdir -p "$link_dir"
			link="$link_dir/libcudart.so"
			if [[ -L "$link" && "$(readlink "$link")" != "$cudart" ]]; then
				ln -sfn -- "$cudart" "$link"
			elif [[ ! -L "$link" ]]; then
				ln -s -- "$cudart" "$link"
			fi
			export LIBRARY_PATH="$link_dir${LIBRARY_PATH:+:$LIBRARY_PATH}"
			export FLASHINFER_EXTRA_LDFLAGS="-L$link_dir -Wl,-rpath,${cudart%/*}"
			echo "Using CUDA runtime at $cudart for FlashInfer and SGLang JIT"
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
