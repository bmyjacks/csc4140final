"""Generate UTC clock frames for testing the frame path without a model."""

import asyncio
import json
import logging
from collections import deque
from collections.abc import Iterator
from colorsys import hsv_to_rgb
from contextlib import suppress
from dataclasses import dataclass, field
from datetime import UTC, datetime
from itertools import islice
from math import cos, sin, tau
from unicodedata import category
from urllib.parse import parse_qs, urlsplit

from PIL import Image, ImageDraw, ImageFont
from websockets.exceptions import ConnectionClosed

from server.lingbot.protocol import SIZE

from .audio import CONFIG as AUDIO_CONFIG
from .audio import stream_audio
from .av1 import stream_av1
from .sfx import CONFIG as SFX_CONFIG

LOG = logging.getLogger(__name__)
WIDTH, HEIGHT = map(int, SIZE.split("x"))
LABEL_FONT = ImageFont.load_default(size=16)
CLOCK_FONT = ImageFont.load_default(size=29)
KEYS = ("W", "A", "S", "D")
HISTORY_LENGTH = 5
MAX_TEXT_BYTES = 1_000
TEXT_WIDTH = 204
TEXT_LINES = 3
TEXT_LINE_HEIGHT = 18
PAN_DISTANCE = 160
PAN_PERIOD_SECONDS = 12


@dataclass
class ClockInput:
    keys: deque[str] = field(default_factory=lambda: deque(maxlen=HISTORY_LENGTH))
    text_lines: tuple[str, ...] = ()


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


def wrap_text(text: str) -> Iterator[str]:
    for paragraph in text.strip().splitlines():
        remaining = "".join(
            " " if category(char) == "Cc" else char for char in paragraph.expandtabs()
        )
        while LABEL_FONT.getlength(remaining) > TEXT_WIDTH:
            stop = 1
            while LABEL_FONT.getlength(remaining[: stop + 1]) <= TEXT_WIDTH:
                stop += 1
            space = remaining.rfind(" ", 1, stop + 1)
            if space != -1:
                stop = space
            yield remaining[:stop].rstrip()
            remaining = remaining[stop:].lstrip()
        yield remaining


def text_preview(text: str) -> tuple[str, ...]:
    lines = list(islice(wrap_text(text), TEXT_LINES + 1))
    if len(lines) > TEXT_LINES:
        lines.pop()
        last = lines[-1]
        while LABEL_FONT.getlength(last + "…") > TEXT_WIDTH:
            last = last[:-1]
        if last != lines[-1] and " " in last:
            last = last.rsplit(" ", 1)[0]
        lines[-1] = last.rstrip() + "…"
    return tuple(lines)


def clock_image(
    now: datetime, keys: tuple[str, ...], text_lines: tuple[str, ...] = ()
) -> Image.Image:
    stamp = now.time().isoformat(timespec="milliseconds")
    phase = tau * (now.timestamp() % PAN_PERIOD_SECONDS) / PAN_PERIOD_SECONDS
    left = round(PAN_DISTANCE * (1 - cos(phase)) / 2)
    image = CLOCK_BACKGROUND.crop((left, 0, left + WIDTH, HEIGHT))
    draw = ImageDraw.Draw(image, "RGBA")
    center_x, center_y = WIDTH // 2, HEIGHT // 2
    panel_bottom = center_y + (99 if text_lines else 93)
    draw.rectangle(
        (center_x - 122, center_y - 55, center_x + 122, panel_bottom),
        fill=(12, 16, 23, 128),
        outline="#445165",
    )
    key_label = "  ".join(keys) if keys else "PRESS W A S D"
    if text_lines:
        key_row = f"LAST 5 KEYS: {key_label}" if keys else key_label
        first_line = 70 - (len(text_lines) - 1) * TEXT_LINE_HEIGHT // 2
        rows = [
            (-40, "SERVER TIME (UTC)", "#a9b7cb", LABEL_FONT),
            (-14, stamp, "#edf0f5", CLOCK_FONT),
            (12, key_row, "#a7e2ba", LABEL_FONT),
            (34, "RELAY TEXT", "#a9b7cb", LABEL_FONT),
        ]
        rows.extend(
            (first_line + index * TEXT_LINE_HEIGHT, line, "#edf0f5", LABEL_FONT)
            for index, line in enumerate(text_lines)
        )
    else:
        rows = [
            (-31, "SERVER TIME (UTC)", "#a9b7cb", LABEL_FONT),
            (7, stamp, "#edf0f5", CLOCK_FONT),
            (48, "LAST 5 KEYS", "#a9b7cb", LABEL_FONT),
            (72, key_label, "#a7e2ba", LABEL_FONT),
        ]
    for offset, text, color, font in rows:
        draw.text(
            (center_x, center_y + offset),
            text,
            fill=color,
            font=font,
            anchor="mm",
            stroke_width=1,
            stroke_fill="#0c1017",
        )
    return image


async def echo_text(client, clock_input, message):
    message_id = message.get("id")
    if type(message_id) is not int or not 1 <= message_id <= 2**53 - 1:
        return
    text = message.get("text")
    reply = {
        "type": "text-error",
        "id": message_id,
        "message": "Send non-blank text up to 1,000 UTF-8 bytes.",
    }
    if isinstance(text, str) and text.strip():
        with suppress(UnicodeEncodeError):
            if len(text.encode("utf-8")) <= MAX_TEXT_BYTES:
                clock_input.text_lines = text_preview(text)
                reply = {"type": "text-echo", "id": message_id, "text": text}
    await client.send(json.dumps(reply, ensure_ascii=False))


async def receive_clock_input(client, clock_input, params, sfx):
    text_enabled = params.get("clock-text") == ["1"]
    audio_enabled = params.get("clock-audio") == ["1"]
    audio_task = None
    try:
        if params.get("clock-input") == ["1"]:
            await client.send("clock-input-v1")
        if text_enabled:
            await client.send("clock-text-v1")
        if audio_enabled:
            await client.send(AUDIO_CONFIG)
        if sfx is not None:
            await client.send(SFX_CONFIG)
        async for raw in client:
            if not isinstance(raw, str):
                continue
            try:
                message = json.loads(raw)
            except (ValueError, RecursionError):
                continue
            if not isinstance(message, dict):
                continue
            kind = message.get("type")
            if kind == "key":
                key = message.get("key")
                if key in KEYS:
                    clock_input.keys.append(key)
            elif text_enabled and kind == "text":
                await echo_text(client, clock_input, message)
            elif sfx is not None and kind == "sfx":
                await sfx.submit(client, message)
            elif audio_enabled and kind == "audio":
                enabled = message.get("enabled")
                stream_id = message.get("id")
                if type(enabled) is not bool:
                    continue
                if enabled and (
                    type(stream_id) is not int or not 0 < stream_id < 2**32
                ):
                    continue
                if audio_task is not None:
                    audio_task.cancel()
                    await asyncio.gather(audio_task, return_exceptions=True)
                    audio_task = None
                if enabled:
                    audio_task = asyncio.create_task(stream_audio(client, stream_id))
    except ConnectionClosed:
        pass
    finally:
        if audio_task is not None:
            audio_task.cancel()
            await asyncio.gather(audio_task, return_exceptions=True)


async def stream_clock(client, sfx=None):
    clock_input = ClockInput()
    params = parse_qs(urlsplit(client.request.path).query)
    if params.get("sfx") != ["1"]:
        sfx = None
    async with asyncio.TaskGroup() as tasks:
        reader = tasks.create_task(
            receive_clock_input(client, clock_input, params, sfx)
        )
        try:
            await stream_av1(
                client,
                lambda: clock_image(
                    datetime.now(UTC), tuple(clock_input.keys), clock_input.text_lines
                ).tobytes(),
            )
        except ConnectionClosed:
            pass
        except (OSError, EOFError, ValueError) as exc:
            LOG.error("Clock stream failed: %s", str(exc) or type(exc).__name__)
            await client.close(code=1011, reason="Clock stream failed")
        finally:
            reader.cancel()
