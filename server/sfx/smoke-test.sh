#!/usr/bin/env bash
set -euo pipefail

sfx_dir="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
exec python3 "$sfx_dir/../smoke-test.py" 30002 "$sfx_dir/launch.sh" \
	python3 "$sfx_dir/test-sfx.py" "$@"
