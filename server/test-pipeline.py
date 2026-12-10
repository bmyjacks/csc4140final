#!/usr/bin/env python3
"""End-to-end WebSocket + optional VLM concurrency test for LingBot-World 2.0."""

import argparse
import base64
import concurrent.futures
import json
import sys
import time
import urllib.request
from pathlib import Path

import msgspec.msgpack
import websocket

ACTIONS = [["W"], ["W", "D"], ["W", "A"], ["S"]]
FRAMES_PER_REQUEST = 16


def extract_webp_frames(msg: dict) -> list[bytes]:
    frames: list[bytes] = []
    if isinstance(msg.get("frames"), list):
        frames.extend(
            bytes(x) for x in msg["frames"] if isinstance(x, (bytes, bytearray))
        )
    for key in ("frame", "data"):
        val = msg.get(key)
        if isinstance(val, (bytes, bytearray)) and val[:4] == b"RIFF":
            frames.append(bytes(val))
    return frames


def read_webp_batch(ws: websocket.WebSocket, header: dict) -> list[bytes]:
    # Large batches carry their payload in the next WebSocket message.
    payload = (
        ws.recv() if header["type"] == "frame_batch_header" else header.get("payload")
    )
    if header.get("content_type") != "image/webp":
        raise ValueError(f"Expected image/webp, got {header.get('content_type')!r}")
    if not isinstance(payload, bytes) or len(payload) != header.get("total_size"):
        raise ValueError("Missing or incorrectly sized WebP batch payload")

    lengths = header.get("payload_lengths")
    if (
        not isinstance(lengths, list)
        or len(lengths) != header.get("num_frames")
        or any(type(length) is not int or length <= 0 for length in lengths)
        or sum(lengths) != len(payload)
    ):
        raise ValueError("Invalid WebP frame lengths in batch header")

    frames = []
    offset = 0
    for length in lengths:
        frames.append(payload[offset : offset + length])
        offset += length
    return frames


def query_vlm(vlm_url: str, model: str, webp_bytes: bytes) -> tuple[float, str]:
    t0 = time.perf_counter()
    b64 = base64.b64encode(webp_bytes).decode("ascii")
    payload = {
        "model": model,
        "max_tokens": 32,
        "messages": [
            {
                "role": "user",
                "content": [
                    {
                        "type": "text",
                        "text": 'Return JSON only: {"scene": "<3 words>", "hazard": false}',
                    },
                    {
                        "type": "image_url",
                        "image_url": {"url": f"data:image/webp;base64,{b64}"},
                    },
                ],
            }
        ],
    }
    req = urllib.request.Request(
        f"{vlm_url.rstrip('/')}/v1/chat/completions",
        data=json.dumps(payload).encode("utf-8"),
        headers={"Content-Type": "application/json"},
    )
    with urllib.request.urlopen(req, timeout=30) as resp:
        body = json.loads(resp.read().decode("utf-8"))
    dt_ms = (time.perf_counter() - t0) * 1000
    text = body["choices"][0]["message"]["content"].strip()
    return dt_ms, text


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument(
        "--ws-url", default="ws://127.0.0.1:30000/v1/realtime_video/generate"
    )
    parser.add_argument(
        "--seed",
        type=Path,
        default=(
            Path("/opt/dlami/nvme/models")
            / "lingbot-world-v2-14b-causal-fast-diffusers/assets/teaser.png"
        ),
    )
    parser.add_argument(
        "--prompt", default="Ancient stone ruins under clear sky, smooth camera motion."
    )
    parser.add_argument("--chunks", type=int, default=5)
    parser.add_argument("--size", default="832x480")
    parser.add_argument(
        "--out-dir", type=Path, default=Path("/opt/dlami/nvme/work/smoke_frames")
    )
    parser.add_argument(
        "--vlm-url",
        default=None,
        help="Optional VLM base URL, e.g. http://127.0.0.1:30001",
    )
    parser.add_argument("--vlm-model", default="Qwen/Qwen2.5-VL-7B-Instruct")
    args = parser.parse_args()

    if args.chunks < 1:
        parser.error("--chunks must be at least 1")
    if not args.seed.exists():
        sys.exit(f"Seed image not found: {args.seed}")
    args.out_dir.mkdir(parents=True, exist_ok=True)

    ws = websocket.create_connection(args.ws_url, timeout=300)
    pool = concurrent.futures.ThreadPoolExecutor(max_workers=2)
    vlm_futures: list[tuple[int, concurrent.futures.Future]] = []
    chunk_times: list[float] = []
    chunk_frames: list[int] = []

    t0 = time.perf_counter()
    ws.send_binary(
        msgspec.msgpack.encode(
            {
                "type": "init",
                "prompt": args.prompt,
                "first_frame": args.seed.read_bytes(),
                "size": args.size,
                "fps": 16,
                "num_frames": FRAMES_PER_REQUEST,
                "max_chunks": args.chunks,
                "num_inference_steps": 4,
                "guidance_scale": 1,
                "realtime_output_format": "webp",
                "output_compression": 92,
            }
        )
    )

    try:
        for i in range(1, args.chunks + 1):
            n_frames = 0
            last_frame: bytes | None = None

            while True:
                raw = ws.recv()
                if raw == "":
                    sys.exit(
                        f"Server closed the connection before completing chunk {i}"
                    )
                if isinstance(raw, str):
                    continue
                msg = msgspec.msgpack.decode(raw)
                if not isinstance(msg, dict):
                    raise ValueError("Expected a MessagePack message map")
                mtype = msg.get("type")

                if mtype == "error":
                    sys.exit(f"Server error on chunk {i}: {msg}")

                is_batch = mtype in ("frame_batch", "frame_batch_header")
                is_frame_message = mtype in ("frame", "video_frame")
                frames = (
                    read_webp_batch(ws, msg) if is_batch else extract_webp_frames(msg)
                )
                if frames:
                    if last_frame is None:
                        (args.out_dir / f"chunk_{i:02d}.webp").write_bytes(frames[0])
                    last_frame = frames[-1]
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
                    dt = time.perf_counter() - t0
                    chunk_times.append(dt)
                    chunk_frames.append(n_frames)
                    print(
                        f"Chunk {i}/{args.chunks}: {n_frames} frames in {dt:.2f}s ({n_frames / dt:.2f} FPS)"
                    )
                    break

            if args.vlm_url and last_frame:
                vlm_futures.append(
                    (
                        i,
                        pool.submit(
                            query_vlm, args.vlm_url, args.vlm_model, last_frame
                        ),
                    )
                )

            if i < args.chunks:
                t0 = time.perf_counter()
                ws.send_binary(
                    msgspec.msgpack.encode(
                        {
                            "type": "event",
                            "kind": "camera_actions",
                            "event_id": i,
                            "payload": {
                                "mode": "state",
                                "transitions": [
                                    {
                                        "actions": ACTIONS[(i - 1) % len(ACTIONS)],
                                        "client_ts_ms": 0,
                                    }
                                ],
                            },
                        }
                    )
                )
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

    for idx, fut in vlm_futures:
        dt_ms, text = fut.result()
        print(f"VLM [chunk {idx}]: {dt_ms:.0f} ms -> {text}")
    pool.shutdown()


if __name__ == "__main__":
    main()
