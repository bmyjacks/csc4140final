"""Check that the relay delivers ordered AV1 video chunks."""

import argparse
import sys
from time import perf_counter

from websockets.exceptions import WebSocketException
from websockets.sync.client import connect

from server.lingbot.protocol import BATCH_TIMEOUT, COLD_START_TIMEOUT

from .av1 import BATCH_END, CHUNK_HEADER, CONFIG, LINGBOT_CONFIG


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
            config = relay.recv(timeout=60)
            if config not in (CONFIG, LINGBOT_CONFIG):
                sys.exit("Missing AV1 stream header")
            timeout = COLD_START_TIMEOUT if config == LINGBOT_CONFIG else 5
            previous = -1
            for number in range(1, args.frames + 1):
                frame = relay.recv(timeout=timeout)
                if config == LINGBOT_CONFIG:
                    timeout = BATCH_TIMEOUT
                if frame == BATCH_END:
                    frame = relay.recv(timeout=timeout)
                elapsed = perf_counter() - started
                if not isinstance(frame, bytes) or len(frame) <= CHUNK_HEADER.size:
                    sys.exit(f"Frame {number} is missing AV1 payload")
                key, timestamp = CHUNK_HEADER.unpack_from(frame)
                if key > 1 or (number == 1 and not key) or timestamp <= previous:
                    sys.exit(f"Frame {number} has an invalid AV1 header")
                previous = timestamp
                kind = f"AV1 {'key' if key else 'delta'} ({timestamp / 1_000_000:.3f}s PTS)"
                print(f"Frame {number}: {kind}, {len(frame):,} bytes at {elapsed:.2f}s")
    except (OSError, WebSocketException) as exc:
        sys.exit(f"Relay probe failed: {str(exc) or type(exc).__name__}")


if __name__ == "__main__":
    main()
