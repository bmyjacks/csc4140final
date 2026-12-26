"""Check that the relay delivers ordered AV1 video chunks."""

import argparse
import json
import sys
from time import perf_counter

from websockets.exceptions import WebSocketException
from websockets.sync.client import connect

from .av1 import CHUNK_HEADER, STREAM_TYPE


def read_header(raw):
    if not isinstance(raw, str):
        raise TypeError("Expected an AV1 stream header")
    header = json.loads(raw)
    if not isinstance(header, dict) or header.get("type") != STREAM_TYPE:
        raise ValueError("Unsupported AV1 stream header")
    if not isinstance(header.get("source"), str) or not header["source"].strip():
        raise ValueError("Missing source name")
    if not isinstance(header.get("features"), list) or not all(
        isinstance(feature, str) for feature in header["features"]
    ):
        raise ValueError("Invalid features")
    for key in ("firstFrameTimeoutMs", "frameTimeoutMs"):
        if type(header.get(key)) is not int or not 0 < header[key] <= 2**31 - 1:
            raise ValueError(f"Invalid {key}")
    return header


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--url", default="ws://127.0.0.1:8765/frames")
    parser.add_argument("--frames", type=int, default=4)
    args = parser.parse_args()
    if args.frames < 1:
        parser.error("--frames must be at least 1")

    started = perf_counter()
    try:
        with connect(args.url, proxy=None, max_size=8 * 1024 * 1024) as relay:
            config = read_header(relay.recv(timeout=60))
            timeout = config["firstFrameTimeoutMs"] / 1000
            previous = -1
            for number in range(1, args.frames + 1):
                deadline = perf_counter() + timeout
                frame = relay.recv(timeout=timeout)
                while isinstance(frame, str) and json.loads(frame).get("type") in (
                    "pending",
                    "chunk-stats",
                ):
                    frame = relay.recv(timeout=max(0, deadline - perf_counter()))
                timeout = config["frameTimeoutMs"] / 1000
                elapsed = perf_counter() - started
                if not isinstance(frame, bytes) or len(frame) <= CHUNK_HEADER.size:
                    sys.exit(f"Frame {number} is missing AV1 payload")
                key, timestamp = CHUNK_HEADER.unpack_from(frame)
                if key > 1 or (number == 1 and not key) or timestamp <= previous:
                    sys.exit(f"Frame {number} has an invalid AV1 header")
                previous = timestamp
                kind = f"AV1 {'key' if key else 'delta'} ({timestamp / 1_000_000:.3f}s PTS)"
                print(f"Frame {number}: {kind}, {len(frame):,} bytes at {elapsed:.2f}s")
    except (OSError, TypeError, ValueError, WebSocketException) as exc:
        sys.exit(f"Relay probe failed: {str(exc) or type(exc).__name__}")


if __name__ == "__main__":
    main()
