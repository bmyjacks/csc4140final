#!/usr/bin/env python3
"""Start one service, run its smoke test, and stop the service."""

import argparse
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


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("port", type=int)
    parser.add_argument("launcher", type=Path)
    parser.add_argument("test", nargs=argparse.REMAINDER)
    args = parser.parse_args()
    if not args.test:
        parser.error("a smoke-test command is required")
    if "--help" in args.test or "-h" in args.test:
        return subprocess.run(args.test).returncode

    service = args.launcher.parent.name
    if port_is_open(args.port):
        sys.exit(f"Cannot start {service}: port {args.port} is already in use")

    print(f"Starting {service} on port {args.port}", flush=True)
    server = subprocess.Popen(["bash", str(args.launcher)], start_new_session=True)
    try:
        deadline = time.monotonic() + 1200
        while time.monotonic() < deadline:
            if server.poll() is not None:
                sys.exit(f"{service} launcher exited with status {server.returncode}")
            if port_is_open(args.port):
                break
            time.sleep(1)
        else:
            sys.exit(f"Timed out waiting for {service} on port {args.port}")

        try:
            return subprocess.run(args.test, timeout=600).returncode
        except subprocess.TimeoutExpired:
            sys.exit(f"{service} smoke test timed out")
    finally:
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


if __name__ == "__main__":
    sys.exit(main())
