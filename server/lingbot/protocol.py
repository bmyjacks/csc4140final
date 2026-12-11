"""WebP generation messages shared by the LingBot relay and smoke test."""

from pathlib import Path

import msgspec.msgpack

WS_URL = "ws://127.0.0.1:30000/v1/realtime_video/generate"
SEED = Path(
    "/opt/dlami/nvme/models/lingbot-world-v2-14b-causal-fast-diffusers/assets/teaser.png"
)
PROMPT = "Ancient stone ruins under clear sky, smooth camera motion."
SIZE = "832x480"
FPS = 16
FRAMES_PER_REQUEST = 16
ACTIONS = [["W"], ["W", "D"], ["W", "A"], ["S"]]
BATCH_TYPES = ("frame_batch", "frame_batch_header")


def init_message(seed: bytes, prompt: str, size: str, chunks: int) -> bytes:
    return msgspec.msgpack.encode(
        {
            "type": "init",
            "prompt": prompt,
            "first_frame": seed,
            "size": size,
            "fps": FPS,
            "num_frames": FRAMES_PER_REQUEST,
            "max_chunks": chunks,
            "num_inference_steps": 4,
            "guidance_scale": 1,
            "realtime_output_format": "webp",
            "output_compression": 92,
        }
    )


def camera_event(event_id: int) -> bytes:
    return msgspec.msgpack.encode(
        {
            "type": "event",
            "kind": "camera_actions",
            "event_id": event_id,
            "payload": {
                "mode": "state",
                "transitions": [
                    {
                        "actions": ACTIONS[(event_id - 1) % len(ACTIONS)],
                        "client_ts_ms": 0,
                    }
                ],
            },
        }
    )


def decode_message(raw: bytes) -> dict:
    msg = msgspec.msgpack.decode(raw)
    if not isinstance(msg, dict):
        raise ValueError("Expected a MessagePack message map")
    return msg


def is_webp(frame: bytes) -> bool:
    return frame[:4] == b"RIFF" and frame[8:12] == b"WEBP"


def extract_webp_frames(msg: dict) -> list[bytes]:
    frames = []
    if isinstance(msg.get("frames"), list):
        frames.extend(
            bytes(frame)
            for frame in msg["frames"]
            if isinstance(frame, (bytes, bytearray))
        )
    for key in ("frame", "data"):
        value = msg.get(key)
        if isinstance(value, (bytes, bytearray)) and value[:4] == b"RIFF":
            frames.append(bytes(value))
    return frames


def split_webp_batch(header: dict, payload: object) -> list[bytes]:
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
