"""Generate UTC clock frames for testing the frame path without a model."""

import asyncio
import json
from collections import deque
from colorsys import hsv_to_rgb
from datetime import UTC, datetime
from io import BytesIO
from math import cos, sin, tau
from urllib.parse import parse_qs, urlsplit

from PIL import Image, ImageDraw, ImageFont
from websockets.exceptions import ConnectionClosed

from server.lingbot.protocol import FPS, SIZE

WIDTH, HEIGHT = map(int, SIZE.split("x"))
LABEL_FONT = ImageFont.load_default(size=16)
CLOCK_FONT = ImageFont.load_default(size=29)
KEYS = ("W", "A", "S", "D")
HISTORY_LENGTH = 5
PAN_DISTANCE = 160
PAN_PERIOD_SECONDS = 12


def make_clock_background() -> Image.Image:
    """Draw a rainbow contour map wide enough to pan behind the clock."""
    width, height = (WIDTH + PAN_DISTANCE) // 2, HEIGHT // 2
    pixels = []
    for row in range(height):
        y = row / height
        for column in range(width):
            x = (2 * column - PAN_DISTANCE / 2) / WIDTH
            hue = (0.85 * x + 0.20 * y + 0.07 * sin(tau * y)) % 1.0
            elevation = (
                sin(tau * (1.3 * x + 0.55 * y))
                + 0.7 * sin(tau * (0.7 * x - 1.6 * y))
                + 0.35 * sin(tau * (2.5 * x + 2.0 * y))
            )
            band = round(elevation * 10) / 10
            rgb = hsv_to_rgb(hue, 0.72, 0.62 + 0.14 * band)
            pixels.append(tuple(round(channel * 255) for channel in rgb))
    image = Image.new("RGB", (width, height))
    image.putdata(pixels)
    return image.resize((WIDTH + PAN_DISTANCE, HEIGHT), Image.Resampling.BICUBIC)


CLOCK_BACKGROUND = make_clock_background()


def encode_avif(
    image: Image.Image, *, quality: int, speed: int, subsampling: str
) -> bytes:
    with BytesIO() as output:
        image.save(
            output,
            format="AVIF",
            quality=quality,
            speed=speed,
            subsampling=subsampling,
            max_threads=2,
            exif=image.info.get("exif"),
        )
        return output.getvalue()


def clock_frame(now: datetime, keys: tuple[str, ...] = ()) -> bytes:
    stamp = now.time().isoformat(timespec="milliseconds")
    phase = tau * (now.timestamp() % PAN_PERIOD_SECONDS) / PAN_PERIOD_SECONDS
    left = round(PAN_DISTANCE * (1 - cos(phase)) / 2)
    image = CLOCK_BACKGROUND.crop((left, 0, left + WIDTH, HEIGHT))
    draw = ImageDraw.Draw(image, "RGBA")
    center_x, center_y = WIDTH // 2, HEIGHT // 2
    draw.rectangle(
        (center_x - 122, center_y - 55, center_x + 122, center_y + 93),
        fill=(12, 16, 23, 128),
        outline="#445165",
    )
    key_label = "  ".join(keys) if keys else "PRESS W A S D"
    for offset, text, color, font in (
        (-31, "SERVER TIME (UTC)", "#a9b7cb", LABEL_FONT),
        (7, stamp, "#edf0f5", CLOCK_FONT),
        (48, "LAST 5 KEYS", "#a9b7cb", LABEL_FONT),
        (72, key_label, "#a7e2ba", LABEL_FONT),
    ):
        draw.text(
            (center_x, center_y + offset),
            text,
            fill=color,
            font=font,
            anchor="mm",
            stroke_width=1,
            stroke_fill="#0c1017",
        )
    return encode_avif(image, quality=80, speed=6, subsampling="4:2:0")


async def receive_keys(client, keys):
    try:
        async for raw in client:
            if not isinstance(raw, str):
                continue
            try:
                message = json.loads(raw)
            except (ValueError, RecursionError):
                continue
            if not isinstance(message, dict) or message.get("type") != "key":
                continue
            key = message.get("key")
            if key in KEYS:
                keys.append(key)
    except ConnectionClosed:
        pass


async def stream_clock(client):
    loop = asyncio.get_running_loop()
    keys = deque(maxlen=HISTORY_LENGTH)
    params = parse_qs(urlsplit(client.request.path).query)
    async with asyncio.TaskGroup() as tasks:
        reader = tasks.create_task(receive_keys(client, keys))
        try:
            if params.get("clock-input") == ["1"]:
                await client.send("clock-input-v1")
            while True:
                started = loop.time()
                frame = await asyncio.to_thread(
                    clock_frame, datetime.now(UTC), tuple(keys)
                )
                await client.send(frame)
                await asyncio.sleep(max(0, 1 / FPS - (loop.time() - started)))
        except ConnectionClosed:
            pass
        finally:
            reader.cancel()
