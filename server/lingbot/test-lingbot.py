#!/usr/bin/env python3
"""Smoke-test LingBot World 2.0 video generation over WebSocket."""

import argparse
import sys
import time
from pathlib import Path

import websocket

from protocol import (
    BATCH_TYPES,
    FRAMES_PER_REQUEST,
    PROMPT,
    SEED,
    SIZE,
    WS_URL,
    camera_event,
    decode_message,
    extract_webp_frames,
    init_message,
    is_webp,
    split_webp_batch,
)


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--ws-url", default=WS_URL)
    parser.add_argument("--seed", type=Path, default=SEED)
    parser.add_argument("--prompt", default=PROMPT)
    parser.add_argument("--chunks", type=int, default=1)
    parser.add_argument("--size", default=SIZE)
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
        ws.send_binary(
            init_message(args.seed.read_bytes(), args.prompt, args.size, args.chunks)
        )
        for i in range(1, args.chunks + 1):
            n_frames = 0
            saved_frame = False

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

                is_batch = mtype in BATCH_TYPES
                is_frame_message = mtype in ("frame", "video_frame")
                if is_batch:
                    payload = (
                        ws.recv()
                        if mtype == "frame_batch_header"
                        else msg.get("payload")
                    )
                    frames = split_webp_batch(msg, payload)
                else:
                    frames = extract_webp_frames(msg)
                if frames:
                    if not all(map(is_webp, frames)):
                        raise ValueError("Expected WebP frame data")
                    if not saved_frame:
                        (args.out_dir / f"chunk_{i:02d}.webp").write_bytes(frames[0])
                        saved_frame = True
                    n_frames += len(frames)
                elif is_frame_message:
                    n_frames += 1

                if is_batch:
                    chunk_complete = msg.get("is_final_frame_batch", True)
                else:
                    chunk_complete = mtype in ("chunk_done", "done") or (
                        (frames or is_frame_message) and n_frames >= FRAMES_PER_REQUEST
                    )
                if chunk_complete:
                    if not saved_frame:
                        raise ValueError("Chunk finished without a WebP frame")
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
