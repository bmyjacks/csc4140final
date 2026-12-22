#!/usr/bin/env bash
set -euo pipefail

forwards=(-N -T -o ExitOnForwardFailure=yes
	-L 127.0.0.1:8765:127.0.0.1:8765
	-L 127.0.0.1:8766:127.0.0.1:8766
	-L 127.0.0.1:8767:127.0.0.1:8767)
if [[ $# -eq 0 ]]; then
	ssh_command=(bash scripts/ec2-gpu-ssh.sh "${forwards[@]}")
elif [[ $# -eq 2 && $1 == --direct && -n $2 && $2 != -* ]]; then
	ssh_command=(ssh -a "${forwards[@]}" "$2")
else
	printf 'Usage: %s [--direct USER@HOST]\n' "$0" >&2
	exit 2
fi

cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.."

cleanup() {
	trap - EXIT INT TERM HUP
	for pid in ${viewer_pid:-} ${tunnel_pid:-}; do
		kill "$pid" 2>/dev/null || true
	done
	wait || true
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM
trap 'exit 129' HUP

"${ssh_command[@]}" &
tunnel_pid=$!

uv run --locked python -m http.server 8080 --bind 127.0.0.1 --directory client/src/client/web &
viewer_pid=$!

printf 'Relay: http://127.0.0.1:8080/\n'
printf 'SFX:   http://127.0.0.1:8080/?frames=ws://127.0.0.1:8767/frames\n'

# macOS ships Bash 3.2, which lacks wait -n.
while kill -0 "$tunnel_pid" 2>/dev/null && kill -0 "$viewer_pid" 2>/dev/null; do
	sleep 1
done
if ! kill -0 "$tunnel_pid" 2>/dev/null; then
	wait "$tunnel_pid"
else
	wait "$viewer_pid"
fi
