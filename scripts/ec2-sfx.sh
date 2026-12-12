#!/usr/bin/env bash
set -euo pipefail

if [[ $# -ne 2 || -z $2 ]]; then
	printf 'Usage: %s {sync|model|relay|tunnel} JUMP_HOST\n' "$0" >&2
	exit 2
fi

action=$1
jump_host=$2
script_dir="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
remote_dir="/opt/dlami/nvme/work/sfx-relay-test"
ssh_gpu="$script_dir/ec2-gpu-ssh.sh"

case "$action" in
sync)
	git -C "$script_dir/.." archive HEAD |
		"$ssh_gpu" "$jump_host" -T -- "mkdir -p '$remote_dir' && tar -xf - -C '$remote_dir'"
	;;
model)
	exec "$ssh_gpu" "$jump_host" -t -- "cd '$remote_dir' && exec ./server/sfx/launch.sh"
	;;
relay)
	exec "$ssh_gpu" "$jump_host" -t -- "cd '$remote_dir' && exec uv run --locked python -m server.relay --mode time --port 8767 --sfx-url http://127.0.0.1:30002/sfx"
	;;
tunnel)
	exec "$ssh_gpu" "$jump_host" -N -T -o ExitOnForwardFailure=yes \
		-L 127.0.0.1:8767:127.0.0.1:8767
	;;
*)
	printf 'Usage: %s {sync|model|relay|tunnel} JUMP_HOST\n' "$0" >&2
	exit 2
	;;
esac
