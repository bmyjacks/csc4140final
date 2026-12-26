#!/usr/bin/env bash
set -euo pipefail

sfx_dir="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
work_dir="/opt/dlami/nvme/work"
stable_audio_dir="$work_dir/stable-audio-3"
venv="$stable_audio_dir/.venv"

export CUDA_VISIBLE_DEVICES=0
export HF_HOME="$work_dir/hf-$(id -u)"
export HF_HUB_CACHE="/opt/dlami/nvme/hf/hub"
export HF_HUB_OFFLINE=1
export UV_CACHE_DIR="$work_dir/uv-cache-$(id -u)"

mkdir -p "$work_dir"
if [[ ! -f "$stable_audio_dir/pyproject.toml" || ! -f "$stable_audio_dir/stable_audio_3/model.py" ]]; then
	git clone https://github.com/Stability-AI/stable-audio-3.git "$stable_audio_dir"
fi

cd -- "$work_dir"
if [[ ! -x "$venv/bin/python" ]]; then
	uv venv --python 3.10 "$venv"
fi

# The upstream CUDA 12.6 wheels lack kernels for the demo's Blackwell GPUs.
uv pip install --python "$venv/bin/python" --no-sources --torch-backend cu128 \
	"torch==2.7.1+cu128" "torchaudio==2.7.1+cu128" \
	--editable "$stable_audio_dir" fastapi uvicorn

exec "$venv/bin/python" -m uvicorn sfx_api:app --app-dir "$sfx_dir" \
	--host 127.0.0.1 --port 30002 --workers 1
