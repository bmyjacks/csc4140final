"""Run the local spaceship viewer and supervise a single EC2 demo session."""

import argparse
import io
import shlex
import signal
import subprocess
import sys
import tarfile
import threading
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
WORK = "/opt/dlami/nvme/work"


def package():
    # Include local edits, but never ship the viewer, journal or virtual environments.
    files = ["server/demo.py", "server/cuda-runtime.sh"]
    for service in ("lingbot", "relay", "sfx", "vlm"):
        for path in sorted((ROOT / "server" / service).iterdir()):
            if path.name.startswith(("test_", "test-", "smoke-test")):
                continue
            if path.suffix in {".py", ".sh", ".webp"} and not path.is_symlink():
                files.append(str(path.relative_to(ROOT)))
    data = io.BytesIO()
    with tarfile.open(fileobj=data, mode="w") as archive:
        for name in files:
            archive.add(ROOT / name, arcname=name, recursive=False)
    return data.getvalue()


def command(scene, size):
    # Read exactly one archive. The remaining SSH stdin is the session heartbeat.
    script = f"""set -euo pipefail
mkdir -p {WORK}/demo-logs
cd {WORK}
exec 9>demo.lock
flock -n 9 || {{ echo 'Another demo is running.' >&2; exit 1; }}
session=$(mktemp -d "$PWD/demo.XXXXXXXX")
trap 'rm -rf -- "$session"' EXIT
head -c {size} | tar -xf - -C "$session"
cd "$session"
export PATH=/opt/dlami/nvme/csc4140-venv/bin:{WORK}/bin:{WORK}/relay-tools/bin:$PATH
/opt/dlami/nvme/csc4140-venv/bin/python -u -m server.demo {shlex.quote(scene)}
"""
    return [
        "bash",
        str(ROOT / "scripts/ec2-gpu-ssh.sh"),
        "-T",
        "-o",
        "ExitOnForwardFailure=yes",
        "-o",
        "ServerAliveInterval=10",
        "-o",
        "ServerAliveCountMax=3",
        "-o",
        "ConnectTimeout=15",
        "-L",
        "127.0.0.1:8765:127.0.0.1:8765",
        "-L",
        "127.0.0.1:8766:127.0.0.1:8766",
        "--",
        "bash -c " + shlex.quote(script),
    ]


class Viewer(SimpleHTTPRequestHandler):
    def log_request(self, code="-", size="-"):
        if str(code).startswith(("4", "5")):
            super().log_request(code, size)


def run(scene):
    data = package()
    handler = partial(Viewer, directory=str(ROOT / "client/src/client/web"))
    with ThreadingHTTPServer(("127.0.0.1", 8080), handler) as viewer:
        print(
            "Starting demo on aws-gpu. Press Ctrl-C to stop all services.", flush=True
        )
        ssh = subprocess.Popen(
            command(scene, len(data)), stdin=subprocess.PIPE, start_new_session=True
        )
        thread = threading.Thread(target=viewer.serve_forever, daemon=True)
        try:
            ssh.stdin.write(data)
            ssh.stdin.flush()
            thread.start()
            while True:
                try:
                    return ssh.wait(timeout=10)
                except subprocess.TimeoutExpired:
                    ssh.stdin.write(b".")
                    ssh.stdin.flush()
        except KeyboardInterrupt:
            print("\nStopping demo…", flush=True)
        finally:
            try:
                ssh.stdin.close()
            except BrokenPipeError:
                pass
            if thread.is_alive():
                viewer.shutdown()
            try:
                ssh.wait(timeout=45)
            except subprocess.TimeoutExpired:
                ssh.kill()
                ssh.wait()
                print("SSH did not confirm shutdown. Check aws-gpu.", file=sys.stderr)
        return ssh.returncode


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--scene", choices=("pelagos", "lumen-shoal", "ember-rift"), default="pelagos"
    )
    args = parser.parse_args()
    for sig in (signal.SIGTERM, signal.SIGHUP):
        signal.signal(sig, signal.default_int_handler)
    try:
        return run(args.scene)
    except OSError as exc:
        sys.exit(f"Demo failed: {exc}")


if __name__ == "__main__":
    sys.exit(main())
