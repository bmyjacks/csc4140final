#!/usr/bin/env python3
"""Smoke-test LingBot World 2.0 video generation over WebSocket."""

import argparse
import sys
import time
from pathlib import Path

import websocket
from PIL import Image
from protocol import (
    BATCH_TYPES,
    HEIGHT,
    PROMPT,
    SEED,
    SIZE,
    WIDTH,
    WS_URL,
    camera_event,
    decode_message,
    init_message,
    split_rgb_batch,
)


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--ws-url", default=WS_URL)
    parser.add_argument("--seed", type=Path, default=SEED)
    parser.add_argument("--prompt", default=PROMPT)
    parser.add_argument("--chunks", type=int, default=1)
    parser.add_argument("--size", choices=[SIZE], default=SIZE)
    parser.add_argument(
        "--out-dir", type=Path, default=Path("/opt/dlami/nvme/work/smoke_frames")
    )
    args = parser.parse_args()

    if args.chunks < 1:
        parser.error("--chunks must be at least 1")
    if not args.seed.exists():
        sys.exit(f"Seed image not found: {args.seed}")
    args.out_dir.mkdir(parents=True, exist_ok=True)

    ws = websocket.create_connection(args.ws_url, timeout=300)
    chunk_times: list[float] = []
    chunk_frames: list[int] = []

    t0 = time.perf_counter()
    try:
        ws.send_binary(init_message(args.seed.read_bytes(), args.prompt, args.chunks))
        for i in range(1, args.chunks + 1):
            n_frames = 0

            while True:
                raw = ws.recv()
                if raw == "":
                    sys.exit(
                        f"Server closed the connection before completing chunk {i}"
                    )
                if isinstance(raw, str):
                    continue
                msg = decode_message(raw)
                mtype = msg.get("type")

                if mtype == "error":
                    sys.exit(f"Server error on chunk {i}: {msg}")

                if mtype not in BATCH_TYPES:
                    continue
                payload = (
                    ws.recv() if mtype == "frame_batch_header" else msg.get("payload")
                )
                frames = split_rgb_batch(msg, payload)
                if not n_frames:
                    image = Image.frombytes("RGB", (WIDTH, HEIGHT), bytes(frames[0]))
                    image.save(args.out_dir / f"chunk_{i:02d}.png")
                n_frames += len(frames)
                if msg.get("is_final_frame_batch", True):
                    dt = time.perf_counter() - t0
                    chunk_times.append(dt)
                    chunk_frames.append(n_frames)
                    print(
                        f"Chunk {i}/{args.chunks}: {n_frames} frames in {dt:.2f}s ({n_frames / dt:.2f} FPS)"
                    )
                    break

            if i < args.chunks:
                t0 = time.perf_counter()
                ws.send_binary(camera_event(i))
    except ValueError as exc:
        sys.exit(f"Invalid server response on chunk {i}: {exc}")
    finally:
        ws.close()

    print("\n--- Summary ---")
    print(f"First chunk:  {chunk_times[0]:.2f}s ({chunk_frames[0]} frames)")
    if len(chunk_times) > 1:
        steady_t = chunk_times[1:]
        steady_f = chunk_frames[1:]
        print(
            f"Steady state: {sum(steady_t) / len(steady_t):.2f} s/chunk ({sum(steady_f) / sum(steady_t):.2f} FPS)"
        )
    print(f"Saved frames: {args.out_dir.resolve()}")


if __name__ == "__main__":
    main()
