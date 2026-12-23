#!/usr/bin/env bash
set -euo pipefail

vlm_dir="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
exec python3 "$vlm_dir/../smoke-test.py" 30003 "$vlm_dir/launch.sh" \
	bash "$vlm_dir/test-vlm.sh" \
	--frame "$vlm_dir/fixtures/clear-stone-passage.webp" \
	--frame "$vlm_dir/fixtures/lava-blocked-passage.webp" "$@"
