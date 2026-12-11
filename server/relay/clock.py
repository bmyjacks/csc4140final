"""Generate UTC clock frames for testing the frame path without a model."""

import asyncio
from datetime import UTC, datetime
from io import BytesIO

from PIL import Image, ImageDraw, ImageFont
from websockets.exceptions import ConnectionClosed

from server.lingbot.protocol import FPS, SIZE

WIDTH, HEIGHT = map(int, SIZE.split("x"))
LABEL_FONT = ImageFont.load_default(size=16)
CLOCK_FONT = ImageFont.load_default(size=29)


def clock_frame(now: datetime) -> bytes:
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
    with BytesIO() as output:
        # Method 0 makes the mostly flat clock frames much larger over SSH.
        image.save(output, format="WEBP", lossless=True, method=1)
        return output.getvalue()


async def stream_clock(client):
    loop = asyncio.get_running_loop()
    try:
        while True:
            started = loop.time()
            await client.send(clock_frame(datetime.now(UTC)))
            await asyncio.sleep(max(0, 1 / FPS - (loop.time() - started)))
    except ConnectionClosed:
        pass
