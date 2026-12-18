#!/usr/bin/env bash
set -euo pipefail

source "$(dirname -- "${BASH_SOURCE[0]}")/ec2-config.sh"

ssh_options=(-a)
while [[ $# -gt 0 ]]; do
	if [[ $1 == -- ]]; then
		shift
		break
	fi
	ssh_options+=("$1")
	shift
done

exec ssh "${ssh_options[@]}" "$gpu_host" "$@"
