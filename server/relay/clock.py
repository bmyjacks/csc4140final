"""Generate UTC clock frames for testing the frame path without a model."""

import asyncio
import json
from collections import deque
from datetime import UTC, datetime
from io import BytesIO
from urllib.parse import parse_qs, urlsplit

from PIL import Image, ImageDraw, ImageFont
from websockets.exceptions import ConnectionClosed

from server.lingbot.protocol import FPS, SIZE

WIDTH, HEIGHT = map(int, SIZE.split("x"))
LABEL_FONT = ImageFont.load_default(size=16)
CLOCK_FONT = ImageFont.load_default(size=29)
KEYS = ("W", "A", "S", "D")
HISTORY_LENGTH = 5


def clock_frame(now: datetime, keys: tuple[str, ...] = ()) -> bytes:
    stamp = now.time().isoformat(timespec="milliseconds")
    image = Image.new("RGB", (WIDTH, HEIGHT), "#0c1017")
    draw = ImageDraw.Draw(image)
    draw.text(
        (WIDTH // 2, HEIGHT // 2 - 31),
        "SERVER TIME (UTC)",
        fill="#a9b7cb",
        font=LABEL_FONT,
        anchor="mm",
    )
    draw.text(
        (WIDTH // 2, HEIGHT // 2 + 7),
        stamp,
        fill="#edf0f5",
        font=CLOCK_FONT,
        anchor="mm",
    )
    draw.text(
        (WIDTH // 2, HEIGHT // 2 + 48),
        "LAST 5 KEYS",
        fill="#a9b7cb",
        font=LABEL_FONT,
        anchor="mm",
    )
    draw.text(
        (WIDTH // 2, HEIGHT // 2 + 72),
        "  ".join(keys) if keys else "PRESS W A S D",
        fill="#a7e2ba",
        font=LABEL_FONT,
        anchor="mm",
    )
    with BytesIO() as output:
        # Method 0 makes the mostly flat clock frames much larger over SSH.
        image.save(output, format="WEBP", lossless=True, method=1)
        return output.getvalue()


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
                await client.send(clock_frame(datetime.now(UTC), tuple(keys)))
                await asyncio.sleep(max(0, 1 / FPS - (loop.time() - started)))
        except ConnectionClosed:
            pass
        finally:
            reader.cancel()
