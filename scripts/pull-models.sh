#!/usr/bin/env bash
set -euo pipefail

cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.."
source scripts/ec2-config.sh

case "${1-}" in
lingbot | vlm | sfx | all)
	model=$1
	shift
	;;
*)
	printf 'Usage: %s {lingbot|vlm|sfx|all} [ANSIBLE_OPTIONS...]\n' "$0" >&2
	exit 2
	;;
esac

run_playbook infra/download-models.yaml --tags "$model" "$@"
