#!/usr/bin/env bash
set -euo pipefail

vlm_dir="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
exec python3 "$vlm_dir/frame_status.py" "$@"
