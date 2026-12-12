"""Generate and stream a stereo Opus test signal for the clock relay."""

import asyncio
import json
import logging
from contextlib import suppress
from struct import Struct

from websockets.exceptions import ConnectionClosed

LOG = logging.getLogger(__name__)
CONFIG = "clock-audio-v1"
PACKET_HEADER = Struct("<BII")  # Audio tag, stream ID, and 20 ms packet index.
AUDIO_TAG = 2
PACKET_INTERVAL = 0.02
OPUS_OPTIONS = ("-c:a", "libopus", "-b:a", "192k", "-vbr", "off")
TICK = r"0.15*sin(2*PI*880*t)*max(0\,1-20*mod(t\,1))"
MOCK_AUDIO = (
    "anoisesrc=r=48000:a=0.12:c=pink:s=11:n=960[left];"
    "anoisesrc=r=48000:a=0.12:c=pink:s=29:n=960[right];"
    "[left][right]amerge=inputs=2[bed];"
    f"aevalsrc={TICK}|{TICK}:s=48000:c=stereo:n=960[tick];"
    "[bed][tick]amix=inputs=2:normalize=0"
)
FFMPEG = (
    "ffmpeg",
    "-hide_banner",
    "-loglevel",
    "error",
    "-nostdin",
    "-f",
    "lavfi",
    "-i",
    MOCK_AUDIO,
    *OPUS_OPTIONS,
    "-frame_duration",
    "20",
    "-f",
    "ogg",
    "-page_duration",
    "20000",
    "-flush_packets",
    "1",
    "pipe:1",
)


async def ogg_packets(stdout):
    """Read Ogg lacing and yield whole packets, without Ogg page headers."""
    packet = bytearray()
    while True:
        async with asyncio.timeout(3):
            header = await stdout.readexactly(27)
            if header[:5] != b"OggS\0":
                raise ValueError("Invalid FFmpeg Ogg page")
            laces = await stdout.readexactly(header[26])
            page = await stdout.readexactly(sum(laces))
        offset = 0
        for size in laces:
            packet.extend(page[offset : offset + size])
            offset += size
            if size < 255:
                yield bytes(packet)
                packet.clear()


async def send_audio(client, stream_id):
    encoder = await asyncio.create_subprocess_exec(
        *FFMPEG, stdout=asyncio.subprocess.PIPE
    )
    try:
        packets = ogg_packets(encoder.stdout)
        for prefix in (b"OpusHead", b"OpusTags"):
            if not (await anext(packets)).startswith(prefix):
                raise ValueError("Invalid FFmpeg Opus headers")
        loop = asyncio.get_running_loop()
        send_at = loop.time()
        index = 0
        async for packet in packets:
            # Pace the synthetic source at the packet interval without a startup burst.
            await asyncio.sleep(max(0, send_at - loop.time()))
            async with asyncio.timeout(1):
                await client.send(
                    PACKET_HEADER.pack(AUDIO_TAG, stream_id, index) + packet
                )
            index += 1
            send_at = max(send_at + PACKET_INTERVAL, loop.time())
    finally:
        with suppress(ProcessLookupError):
            encoder.kill()
        await encoder.stdout.read()
        await encoder.wait()


async def stream_audio(client, stream_id):
    try:
        await send_audio(client, stream_id)
    except ConnectionClosed:
        pass
    except (OSError, EOFError, ValueError) as exc:
        LOG.error("Clock audio stream failed: %s", str(exc) or type(exc).__name__)
        with suppress(ConnectionClosed, TimeoutError):
            async with asyncio.timeout(1):
                await client.send(json.dumps({"type": "audio-error", "id": stream_id}))
