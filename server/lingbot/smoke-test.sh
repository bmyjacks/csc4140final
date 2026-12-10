#!/usr/bin/env bash
set -euo pipefail

lingbot_dir="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
exec python3 "$lingbot_dir/../smoke-test.py" 30000 "$lingbot_dir/launch.sh" \
	python3 "$lingbot_dir/test-lingbot.py" "$@"
