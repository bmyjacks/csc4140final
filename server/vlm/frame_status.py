"""Send a WebP frame directly to Qwen4 and validate its status response."""

import argparse
import base64
import json
import sys
import time
import urllib.request
from pathlib import Path

MODEL = "Qwen/Qwen4-35B-A3B-FP8"


def query_vlm(vlm_url: str, model: str, webp_bytes: bytes) -> tuple[float, str]:
    t0 = time.perf_counter()
    b64 = base64.b64encode(webp_bytes).decode("ascii")
    payload = {
        "model": model,
        "max_tokens": 64,
        "temperature": 0,
        "response_format": {"type": "json_object"},
        "chat_template_kwargs": {"enable_thinking": False},
        "messages": [
            {
                "role": "user",
                "content": [
                    {
                        "type": "text",
                        "text": (
                            "Analyze this game frame. Return only a JSON object "
                            'with "scene" (a description of at most three words) '
                            'and "hazard" (true if a visible hazard threatens the '
                            "player, false otherwise)."
                        ),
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
    # The HTTP listener can open before SGLang finishes compiling CUDA kernels.
    with urllib.request.urlopen(req, timeout=180) as resp:
        body = json.load(resp)
    dt_ms = (time.perf_counter() - t0) * 1000
    message = body["choices"][0]["message"]
    if (message.get("reasoning_content") or "").strip():
        raise ValueError("VLM returned reasoning even though thinking was disabled")
    text = (message.get("content") or "").strip()
    status = json.loads(text)
    if (
        not isinstance(status, dict)
        or not isinstance(status.get("scene"), str)
        or not 1 <= len(status["scene"].split()) <= 3
        or not isinstance(status.get("hazard"), bool)
    ):
        raise ValueError(f"Invalid VLM frame status: {text}")
    return dt_ms, text


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--frame",
        type=Path,
        action="append",
        required=True,
        help="WebP image to analyze (repeatable)",
    )
    parser.add_argument("--vlm-url", default="http://127.0.0.1:30003")
    parser.add_argument("--vlm-model", default=MODEL)
    args = parser.parse_args()

    try:
        for path in args.frame:
            frame = path.read_bytes()
            if frame[:4] != b"RIFF" or frame[8:12] != b"WEBP":
                raise ValueError(f"Expected a WebP image: {path}")
            dt_ms, text = query_vlm(args.vlm_url, args.vlm_model, frame)
            print(f"{path}: {text} ({dt_ms:.0f} ms)")
    except (OSError, ValueError, KeyError, IndexError, TypeError) as exc:
        sys.exit(f"VLM smoke test failed: {exc}")


if __name__ == "__main__":
    main()
