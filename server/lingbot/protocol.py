"""Raw RGB generation messages shared by the LingBot relay and smoke test."""

from pathlib import Path

import msgspec.msgpack

WS_URL = "ws://127.0.0.1:30000/v1/realtime_video/generate"
SEED = Path(__file__).with_name("forest-shrine.png")
PROMPT = (
    "First-person exploration of a quiet Japanese forest shrine in autumn. "
    "A broad stone path passes under vermilion torii gates toward a sunlit "
    "cedar grove. Glowing stone lanterns line the path among green ferns. "
    "Orange maple leaves drift gently through the morning mist. "
    "Painterly game environment, smooth eye-level camera motion, no people."
)
SIZE = "832x480"
WIDTH, HEIGHT = map(int, SIZE.split("x"))
FRAME_BYTES = WIDTH * HEIGHT * 3
FPS = 16
FRAMES_PER_REQUEST = 16
COLD_START_TIMEOUT = 600
BATCH_TIMEOUT = 60
ACTIONS = [["W"], ["W", "D"], ["W", "A"], ["S"]]
BATCH_TYPES = ("frame_batch", "frame_batch_header")


def init_message(seed: bytes, prompt: str, chunks: int | None) -> bytes:
    return msgspec.msgpack.encode(
        {
            "type": "init",
            "prompt": prompt,
            "first_frame": seed,
            "size": SIZE,
            "fps": FPS,
            "num_frames": FRAMES_PER_REQUEST,
            "max_chunks": chunks,
            "num_inference_steps": 4,
            "guidance_scale": 1,
            "realtime_output_format": "raw",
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
    return msgspec.msgpack.decode(raw, type=dict)


def split_rgb_batch(header: dict, payload: object) -> list[memoryview]:
    count = header.get("num_frames")
    if (
        header.get("content_type") != "application/x-raw-rgb"
        or header.get("format", "rgb24") != "rgb24"
        or header.get("width", WIDTH) != WIDTH
        or header.get("height", HEIGHT) != HEIGHT
        or header.get("channels", 3) != 3
        or header.get("bytes_per_frame", FRAME_BYTES) != FRAME_BYTES
        or type(count) is not int
        or not 1 <= count <= FRAMES_PER_REQUEST
        or not isinstance(payload, bytes)
        or len(payload) != header.get("total_size")
        or len(payload) != count * FRAME_BYTES
    ):
        raise ValueError(f"Expected a packed {SIZE} RGB24 batch")
    view = memoryview(payload)
    return [view[i : i + FRAME_BYTES] for i in range(0, len(view), FRAME_BYTES)]
