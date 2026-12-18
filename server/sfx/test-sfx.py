#!/usr/bin/env python3
"""Request a sound effect and verify that the service returns a playable WAV."""

import argparse
import io
import json
import sys
import time
import urllib.error
import urllib.request
import wave
from pathlib import Path


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--url", default="http://127.0.0.1:30002/sfx")
    parser.add_argument(
        "--prompt", default="Heavy stone door grinding open in a cavern"
    )
    parser.add_argument("--duration", type=float, default=3)
    parser.add_argument("--timeout", type=float, default=180)
    parser.add_argument(
        "--output", type=Path, default=Path("/opt/dlami/nvme/work/sfx-test.wav")
    )
    args = parser.parse_args()

    request = urllib.request.Request(
        args.url,
        data=json.dumps({"prompt": args.prompt, "duration": args.duration}).encode(
            "utf-8"
        ),
        headers={"Content-Type": "application/json"},
        method="POST",
    )
    start = time.perf_counter()
    try:
        with urllib.request.urlopen(request, timeout=args.timeout) as response:
            content_type = response.headers.get_content_type()
            if content_type != "audio/wav":
                sys.exit(f"Expected audio/wav, got {content_type}")
            audio = response.read()
    except urllib.error.HTTPError as exc:
        detail = exc.read(1024).decode(errors="replace")
        sys.exit(f"SFX request failed (HTTP {exc.code}): {detail}")
    except OSError as exc:
        sys.exit(f"SFX request failed: {exc}")
    elapsed = time.perf_counter() - start

    try:
        with wave.open(io.BytesIO(audio), "rb") as wav:
            frames = wav.getnframes()
            sample_rate = wav.getframerate()
            channels = wav.getnchannels()
            frame_size = channels * wav.getsampwidth()
            samples = wav.readframes(frames)
    except (wave.Error, EOFError) as exc:
        sys.exit(f"Invalid WAV response: {exc}")

    if not frames or len(samples) != frames * frame_size:
        sys.exit("WAV contains no audio or is truncated")
    if abs(frames - args.duration * sample_rate) > 1:
        sys.exit(
            f"Expected {args.duration:g}s of audio, got {frames / sample_rate:.3f}s"
        )
    if not any(samples):
        sys.exit("WAV is silent")

    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_bytes(audio)
    print(
        f"Saved {args.output}: {frames / sample_rate:.3f}s, "
        f"{sample_rate} Hz, {channels} channels (request took {elapsed:.2f}s)"
    )


if __name__ == "__main__":
    main()
