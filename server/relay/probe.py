"""Check that the relay delivers individual binary WebP messages."""

import argparse
import sys
from time import perf_counter

from websockets.exceptions import WebSocketException
from websockets.sync.client import connect

from server.lingbot.protocol import is_webp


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
            for number in range(1, args.frames + 1):
                frame = relay.recv(timeout=310)
                if not isinstance(frame, bytes) or not is_webp(frame):
                    sys.exit(f"Message {number} is not a binary WebP frame")
                elapsed = perf_counter() - started
                print(f"Frame {number}: {len(frame):,} bytes at {elapsed:.2f}s")
    except (OSError, WebSocketException) as exc:
        sys.exit(f"Relay probe failed: {str(exc) or type(exc).__name__}")


if __name__ == "__main__":
    main()
