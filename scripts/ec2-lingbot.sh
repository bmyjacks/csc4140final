#!/usr/bin/env bash
set -euo pipefail

script_dir="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
ssh_gpu="$script_dir/ec2-gpu-ssh.sh"
remote_dir="/opt/dlami/nvme/work/lingbot-relay"
venv="/opt/dlami/nvme/csc4140-venv"

case "$*" in
sync)
	# The spaceship and its textures stay on the laptop.
	git -C "$script_dir/.." archive HEAD -- server/cuda-runtime.sh server/lingbot server/relay server/vlm |
		bash "$ssh_gpu" -T -- "mkdir -p '$remote_dir' && tar -xf - -C '$remote_dir'"
	;;
model)
	exec bash "$ssh_gpu" -t -- "cd '$remote_dir' && exec env PATH=$venv/bin:\$PATH bash server/lingbot/launch.sh"
	;;
qwen)
	exec bash "$ssh_gpu" -t -- "cd '$remote_dir' && exec env PATH=$venv/bin:\$PATH bash server/vlm/launch.sh"
	;;
captions)
	exec bash "$ssh_gpu" -t -- "cd '$remote_dir' && exec '$venv/bin/python' -m server.vlm.captions"
	;;
relay | "relay --scene pelagos" | "relay --scene lumen-shoal" | "relay --scene ember-rift")
	exec bash "$ssh_gpu" -t -- "cd '$remote_dir' && exec '$venv/bin/python' -m server.relay --mode lingbot ${*:2}"
	;;
*)
	printf 'Usage: bash %s {sync|model|qwen|captions|relay [--scene pelagos|lumen-shoal|ember-rift]}\n' "$0" >&2
	exit 2
	;;
esac
