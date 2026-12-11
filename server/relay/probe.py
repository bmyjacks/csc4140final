"""Check that the relay delivers AV1 video chunks or WebP frames."""

import argparse
import sys
from io import BytesIO
from time import perf_counter

from PIL import Image
from websockets.exceptions import WebSocketException
from websockets.sync.client import connect

from .av1 import CHUNK_HEADER, CONFIG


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
            frame = relay.recv(timeout=310)
            av1 = frame == CONFIG
            if av1:
                frame = relay.recv(timeout=5)
            for number in range(1, args.frames + 1):
                elapsed = perf_counter() - started
                if not isinstance(frame, bytes):
                    sys.exit(f"Message {number} is not binary")
                if av1:
                    if len(frame) <= CHUNK_HEADER.size:
                        sys.exit(f"Frame {number} is missing AV1 payload")
                    key, timestamp = CHUNK_HEADER.unpack_from(frame)
                    if key > 1 or (number == 1 and not key):
                        sys.exit(f"Frame {number} has an invalid AV1 keyframe flag")
                    kind = f"AV1 {'key' if key else 'delta'} ({timestamp / 1_000_000:.3f}s PTS)"
                else:
                    with Image.open(BytesIO(frame), formats=("WEBP",)) as image:
                        kind = image.format
                print(f"Frame {number}: {kind}, {len(frame):,} bytes at {elapsed:.2f}s")
                if number < args.frames:
                    frame = relay.recv(timeout=5 if av1 else 310)
    except (OSError, WebSocketException) as exc:
        sys.exit(f"Relay probe failed: {str(exc) or type(exc).__name__}")


if __name__ == "__main__":
    main()
