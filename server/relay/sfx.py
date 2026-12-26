"""Request a generated sound effect and return it as a short Ogg Opus clip."""

import asyncio
import json
import logging
import subprocess
from contextlib import suppress
from http.client import HTTPConnection, HTTPException
from struct import Struct
from urllib.request import Request, urlopen

from websockets.exceptions import ConnectionClosed

from server.vlm.frame_status import MODEL

from .audio import OPUS_OPTIONS

LOG = logging.getLogger(__name__)
CLIP_TAG = 3
CLIP_HEADER = Struct("<BI")  # Clip tag and request ID.
MAX_WAV_SIZE = 2 * 1024 * 1024
MAX_CLIP_SIZE = 128 * 1024
MAX_PROMPT_LENGTH = 1000
CLIP_SECONDS = 3
FEATURES = ("sfx", "game-sfx")
EVENTS = {
    "jump": "Spaceship hyperspace jump, rising turbine whine into a fast sweeping whoosh.",
    "warning": "Supernova warning inside a spacecraft, three urgent electronic alarm pulses.",
    "shield": "Energy shield powering on, bright electric surge settling into a low hum.",
    "impact": (
        "Inside a spaceship cabin, a supernova shock wave strikes immediately: "
        "a sharp deep boom followed by a brief metallic hull rattle fading away."
    ),
}


def sound_prompt(event):
    """Only fixed sound descriptions reach Qwen4. Manual prompts bypass it."""
    fallback = EVENTS[event]
    request = {
        "model": MODEL,
        "chat_template_kwargs": {"enable_thinking": False},
        "messages": [
            {
                "role": "user",
                "content": (
                    "Write one English text-to-audio prompt for a three-second game "
                    "sound effect. Describe the onset, texture and decay in under 30 "
                    "words. No music or speech. Return only the prompt. Sound: "
                    + fallback
                ),
            }
        ],
        "max_tokens": 64,
        "temperature": 0.5,
    }
    connection = HTTPConnection("127.0.0.1", 30003, timeout=3)
    try:
        connection.request(
            "POST",
            "/v1/chat/completions",
            json.dumps(request),
            {"Content-Type": "application/json"},
        )
        response = connection.getresponse()
        if response.status != 200:
            return fallback
        choice = json.loads(response.read(65536))["choices"][0]
        text = choice["message"]["content"]
        if (
            choice.get("finish_reason") == "stop"
            and isinstance(text, str)
            and 10 <= len(text.strip()) <= 300
            and text.strip().isprintable()
            and "<" not in text
        ):
            return text.strip()
    except (OSError, HTTPException, ValueError, KeyError, IndexError, TypeError):
        LOG.info("Using built-in prompt for %s", event)
    finally:
        connection.close()
    return fallback


def generate_clip(url: str, prompt: str) -> bytes:
    request = Request(
        url,
        data=json.dumps({"prompt": prompt, "duration": CLIP_SECONDS}).encode("utf-8"),
        headers={"Content-Type": "application/json"},
        method="POST",
    )
    with urlopen(request, timeout=180) as response:
        if response.headers.get_content_type() != "audio/wav":
            raise ValueError("Expected a WAV response")
        wav = response.read(MAX_WAV_SIZE + 1)
    if not wav or len(wav) > MAX_WAV_SIZE:
        raise ValueError("Empty or oversized WAV response")

    result = subprocess.run(
        (
            "ffmpeg",
            "-hide_banner",
            "-loglevel",
            "error",
            "-nostdin",
            "-f",
            "wav",
            "-i",
            "pipe:0",
            "-t",
            str(CLIP_SECONDS),
            "-ac",
            "2",
            *OPUS_OPTIONS,
            "-f",
            "ogg",
            "pipe:1",
        ),
        input=wav,
        capture_output=True,
        check=True,
        timeout=10,
    )
    if len(result.stdout) > MAX_CLIP_SIZE or not result.stdout.startswith(b"OggS"):
        raise ValueError("Invalid or oversized Opus clip")
    return result.stdout


async def send_error(client, request_id, message):
    await client.send(
        json.dumps({"type": "sfx-error", "id": request_id, "message": message})
    )


class SfxRelay:
    def __init__(self, url: str):
        self.url = url
        self.active = None

    async def submit(self, client, message):
        request_id = message.get("id")
        if type(request_id) is not int or not 0 < request_id < 2**32:
            return
        prompt = message.get("prompt")
        event = message.get("event")
        if "event" in message:
            if not isinstance(event, str) or event not in EVENTS or "prompt" in message:
                await send_error(client, request_id, "Invalid sound event.")
                return
        elif (
            not isinstance(prompt, str)
            or not prompt.strip()
            or len(prompt) > MAX_PROMPT_LENGTH
        ):
            await send_error(
                client, request_id, "Enter a non-blank prompt up to 1,000 characters."
            )
            return
        if self.active is not None and not self.active.done():
            await send_error(client, request_id, "The SFX model is busy. Try again.")
            return
        # Keep the slot occupied if the browser disconnects during inference.
        self.active = asyncio.create_task(
            self.generate(client, request_id, prompt, event)
        )

    async def generate(self, client, request_id, prompt, event):
        with suppress(ConnectionClosed):
            try:
                if event:
                    prompt = await asyncio.to_thread(sound_prompt, event)
                clip = await asyncio.to_thread(generate_clip, self.url, prompt)
            except (
                OSError,
                HTTPException,
                ValueError,
                subprocess.SubprocessError,
            ) as exc:
                LOG.warning("SFX generation failed: %s", exc)
                await send_error(
                    client, request_id, "Could not generate sound. Try again."
                )
            else:
                await client.send(CLIP_HEADER.pack(CLIP_TAG, request_id) + clip)
