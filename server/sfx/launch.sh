#!/usr/bin/env bash
set -euo pipefail

sfx_dir="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
work_dir="/opt/dlami/nvme/work"
stable_audio_dir="$work_dir/stable-audio-3"

export CUDA_VISIBLE_DEVICES=0
export HF_HOME="/opt/dlami/nvme/hf"
export HF_HUB_CACHE="$HF_HOME/hub"
export HF_HUB_OFFLINE=1
export UV_CACHE_DIR="/opt/dlami/nvme/uv-cache"

mkdir -p "$work_dir"
if [[ ! -f "$stable_audio_dir/pyproject.toml" || ! -f "$stable_audio_dir/stable_audio_3/model.py" ]]; then
	git clone https://github.com/Stability-AI/stable-audio-3.git "$stable_audio_dir"
fi

cd -- "$work_dir"
exec uv run --project "$stable_audio_dir" --no-dev --with fastapi --with uvicorn \
	uvicorn sfx_api:app --app-dir "$sfx_dir" \
	--host 127.0.0.1 --port 30002 --workers 1
