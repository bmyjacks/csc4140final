#!/usr/bin/env bash
set -euo pipefail

if [[ $# -eq 0 || -z $1 ]]; then
	printf 'Usage: %s JUMP_HOST [SSH_OPTIONS...] [-- REMOTE_COMMAND...]\n' "$0" >&2
	exit 2
fi

jump_host=$1
shift
ssh_options=(-a)
while [[ $# -gt 0 ]]; do
	if [[ $1 == -- ]]; then
		shift
		break
	fi
	ssh_options+=("$1")
	shift
done

exec ssh "${ssh_options[@]}" -J "$jump_host" -o IdentitiesOnly=yes \
	-i "$HOME/Downloads/apsouth1.pem" ubuntu@3.110.180.80 "$@"
