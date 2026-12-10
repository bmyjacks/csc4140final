#!/usr/bin/env python3
"""Start and smoke-test each prepared service on the model host."""

import os
import signal
import socket
import subprocess
import sys
import time
from contextlib import suppress
from pathlib import Path


def port_is_open(port: int) -> bool:
    try:
        with socket.create_connection(("127.0.0.1", port), timeout=1):
            return True
    except OSError:
        return False


def wait_for_server(server: subprocess.Popen, port: int) -> None:
    deadline = time.monotonic() + 1200
    while time.monotonic() < deadline:
        if server.poll() is not None:
            raise RuntimeError(f"Launcher exited with status {server.returncode}")
        if port_is_open(port):
            return
        time.sleep(1)
    raise RuntimeError(f"Timed out waiting for port {port}")


def stop_server(server: subprocess.Popen) -> None:
    with suppress(ProcessLookupError):
        os.killpg(server.pid, signal.SIGTERM)
    try:
        server.wait(timeout=15)
    except subprocess.TimeoutExpired:
        pass
    finally:
        with suppress(ProcessLookupError):
            os.killpg(server.pid, signal.SIGKILL)
        server.wait()


def smoke_test(
    server_dir: Path, service: str, port: int, tests: list[list[str]]
) -> None:
    log_path = server_dir.parent / f"{service}.log"
    print(f"Testing {service} on port {port}", flush=True)
    with log_path.open("wb") as log:
        server = subprocess.Popen(
            ["bash", str(server_dir / service / "launch.sh")],
            stdout=log,
            stderr=subprocess.STDOUT,
            start_new_session=True,
        )
        try:
            wait_for_server(server, port)
            for test in tests:
                subprocess.run(test, check=True, timeout=360)
        finally:
            stop_server(server)


def main() -> None:
    stage = Path(sys.argv[1]).resolve()
    server_dir = stage / "server"
    fixtures = server_dir / "vlm" / "fixtures"
    services = [
        (
            "lingbot",
            30000,
            [
                [
                    sys.executable,
                    str(server_dir / "lingbot" / "test-lingbot.py"),
                    "--out-dir",
                    str(stage / "smoke_frames"),
                ]
            ],
        ),
        (
            "vlm",
            30001,
            [
                [
                    "bash",
                    str(server_dir / "vlm" / "test-vlm.sh"),
                    "--frame",
                    str(fixtures / name),
                ]
                for name in ("clear-stone-passage.webp", "lava-blocked-passage.webp")
            ],
        ),
        (
            "sfx",
            30002,
            [
                [
                    sys.executable,
                    str(server_dir / "sfx" / "test-sfx.py"),
                    "--output",
                    str(stage / "sfx-test.wav"),
                ]
            ],
        ),
    ]

    for service, port, _ in services:
        if port_is_open(port):
            sys.exit(f"Cannot smoke-test {service}: port {port} is already in use")

    for service, port, tests in services:
        try:
            smoke_test(server_dir, service, port, tests)
        except (OSError, RuntimeError, subprocess.SubprocessError) as exc:
            log_path = stage / f"{service}.log"
            if log_path.exists():
                with log_path.open("rb") as log:
                    log.seek(max(0, log_path.stat().st_size - 16384))
                    print(log.read().decode(errors="replace"), file=sys.stderr)
            sys.exit(f"{service} smoke test failed: {exc}")


if __name__ == "__main__":
    main()
