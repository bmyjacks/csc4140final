"""Supervise the GPU services for the lifetime of the laptop SSH session."""

import os
import select
import shutil
import signal
import socket
import subprocess
import sys
import time
from contextlib import suppress
from http.client import HTTPConnection, HTTPException
from pathlib import Path

LOGS = Path("/opt/dlami/nvme/work/demo-logs")


def services(scene):
    return [
        ("qwen", 30003, "/health", ["bash", "server/vlm/launch.sh"]),
        ("lingbot", 30000, "/health", ["bash", "server/lingbot/launch.sh"]),
        ("sfx", 30002, "/openapi.json", ["bash", "server/sfx/launch.sh"]),
        ("captions", 8766, "/captions", [sys.executable, "-m", "server.vlm.captions"]),
        (
            "relay",
            8765,
            None,
            [
                sys.executable,
                "-m",
                "server.relay",
                "--mode",
                "lingbot",
                "--scene",
                scene,
                "--sfx-url",
                "http://127.0.0.1:30002/sfx",
            ],
        ),
    ]


def ready(port, path):
    if path is None:
        with socket.socket() as sock:
            sock.settimeout(1)
            return sock.connect_ex(("127.0.0.1", port)) == 0
    conn = HTTPConnection("127.0.0.1", port, timeout=2)
    try:
        if path == "/captions":
            conn.request("OPTIONS", path, headers={"Origin": "http://127.0.0.1:8080"})
        else:
            conn.request("GET", path)
        return conn.getresponse().status in (200, 204)
    except (OSError, HTTPException):
        return False
    finally:
        conn.close()


def preflight(plan):
    for port in [30001, *(item[1] for item in plan)]:
        if ready(port, None):
            raise RuntimeError(
                f"Port {port} is already in use. Stop the existing service first."
            )
    encoders = subprocess.check_output(
        ["ffmpeg", "-hide_banner", "-encoders"], text=True, timeout=10
    ).split()
    for codec in ("libaom-av1", "libopus"):
        if codec not in encoders:
            raise RuntimeError(f"FFmpeg lacks {codec}")
    for tool in ("uv", "sglang"):
        if shutil.which(tool) is None:
            raise RuntimeError(f"Missing {tool}; prepare the EC2 host first.")


def stop(children):
    # Include model workers and FFmpeg, even if their launcher exited first.
    def terminate(sig):
        for child in reversed(list(children.values())):
            with suppress(ProcessLookupError):
                os.killpg(child.pid, sig)

    terminate(signal.SIGTERM)
    deadline = time.monotonic() + 20
    for child in children.values():
        with suppress(subprocess.TimeoutExpired):
            child.wait(timeout=max(0, deadline - time.monotonic()))
    terminate(signal.SIGKILL)
    for child in children.values():
        child.wait()


def run(scene):
    plan = services(scene)
    preflight(plan)
    children = {}
    heartbeat = time.monotonic()

    def check(delay):
        nonlocal heartbeat
        if select.select([sys.stdin], [], [], delay)[0]:
            if not os.read(0, 4096):
                raise KeyboardInterrupt
            heartbeat = time.monotonic()
        if time.monotonic() - heartbeat > 60:
            raise RuntimeError("Lost the laptop heartbeat")
        for name, child in children.items():
            if child.poll() is not None:
                raise RuntimeError(
                    f"{name} exited ({child.returncode}); see {LOGS}/{name}.log"
                )

    try:
        for name, port, path, args in plan:
            check(0)
            print(f"Starting {name} on {port}…")
            with (LOGS / f"{name}.log").open("w") as log:
                children[name] = subprocess.Popen(
                    args,
                    stdin=subprocess.DEVNULL,
                    stdout=log,
                    stderr=subprocess.STDOUT,
                    start_new_session=True,
                )
            deadline = time.monotonic() + 1200
            while not ready(port, path):
                if time.monotonic() >= deadline:
                    raise RuntimeError(f"{name} timed out; see {LOGS}/{name}.log")
                check(1)
        print(f"Ready: http://127.0.0.1:8080/ ({scene})")
        while True:
            check(2)
    except KeyboardInterrupt:
        pass
    finally:
        for sig in (signal.SIGINT, signal.SIGTERM, signal.SIGHUP):
            signal.signal(sig, signal.SIG_IGN)
        stop(children)
        print("Demo services stopped.")


if __name__ == "__main__":
    for sig in (signal.SIGTERM, signal.SIGHUP):
        signal.signal(sig, signal.default_int_handler)
    try:
        run(sys.argv[1])
    except (RuntimeError, OSError, subprocess.SubprocessError) as exc:
        sys.exit(f"Demo startup or service failure: {exc}")
