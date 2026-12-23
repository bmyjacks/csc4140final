"""Encode RGB24 with FFmpeg and relay individual AV1 temporal units."""

import asyncio
import json
from contextlib import asynccontextmanager, suppress
from struct import Struct

from server.lingbot.protocol import FPS, SIZE

STREAM_TYPE = "av1-v2"
PENDING = json.dumps({"type": "pending"})
CHUNK_HEADER = Struct("<BQ")  # Keyframe flag, then presentation time in µs.
IVF_PACKET = Struct("<IQ")  # Payload size and timestamp in IVF time-base units.
MAX_CHUNK_SIZE = 8 * 1024 * 1024

FFMPEG = (
    "ffmpeg",
    "-hide_banner",
    "-loglevel",
    "error",
    "-nostdin",
    # Both sources supply packed RGB at the target frame rate.
    "-f",
    "rawvideo",
    "-pixel_format",
    "rgb24",
    "-video_size",
    SIZE,
    "-framerate",
    str(FPS),
    "-probesize",
    "32",
    "-analyzeduration",
    "0",
    "-i",
    "pipe:0",
    # Realtime AV1 with a one-second GOP and no lookahead.
    "-c:v",
    "libaom-av1",
    "-pix_fmt",
    "yuv420p",
    "-usage",
    "realtime",
    "-cpu-used",
    "8",
    "-lag-in-frames",
    "0",
    "-threads",
    "4",
    "-row-mt",
    "1",
    "-b:v",
    "600k",
    "-minrate",
    "600k",
    "-maxrate",
    "600k",
    "-bufsize",
    "300k",
    "-g",
    str(FPS),
    "-flush_packets",
    "1",
    "-f",
    "ivf",
    "pipe:1",
)


def stream_header(
    source, *, first_frame_timeout, frame_timeout, features=(), first_sector=None
):
    """First message on /frames. The source name is only a display label."""
    return json.dumps(
        {
            "type": STREAM_TYPE,
            "source": source,
            "features": list(features),
            **({"firstSector": first_sector} if first_sector else {}),
            "firstFrameTimeoutMs": first_frame_timeout * 1000,
            "frameTimeoutMs": frame_timeout * 1000,
        }
    )


def is_keyframe(payload: bytes) -> bool:
    """libaom begins its realtime keyframes with an AV1 sequence header."""
    # Skip the optional empty temporal delimiter before inspecting the OBU type.
    offset = 2 if payload.startswith(b"\x12\x00") else 0
    return len(payload) > offset and ((payload[offset] >> 3) & 0x0F) == 1


async def read_time_base(stdout):
    header = await asyncio.wait_for(stdout.readexactly(32), timeout=5)
    if header[:8] != b"DKIF\x00\x00\x20\x00" or header[8:12] != b"AV01":
        raise ValueError("Invalid FFmpeg IVF stream header")
    rate = int.from_bytes(header[16:20], "little")
    scale = int.from_bytes(header[20:24], "little")
    if not rate or not scale:
        raise ValueError("Invalid FFmpeg IVF time base")
    return rate, scale


async def send_packet(client, stdout, time_base):
    rate, scale = time_base
    async with asyncio.timeout(5):
        size, pts = IVF_PACKET.unpack(await stdout.readexactly(IVF_PACKET.size))
        if not 0 < size <= MAX_CHUNK_SIZE - CHUNK_HEADER.size:
            raise ValueError("Invalid FFmpeg IVF packet size")
        payload = await stdout.readexactly(size)
    timestamp = pts * scale * 1_000_000 // rate
    async with asyncio.timeout(1):
        await client.send(CHUNK_HEADER.pack(is_keyframe(payload), timestamp) + payload)


async def send_chunks(client, stdout):
    time_base = await read_time_base(stdout)
    while True:
        await send_packet(client, stdout, time_base)


@asynccontextmanager
async def open_encoder():
    encoder = await asyncio.create_subprocess_exec(
        *FFMPEG, stdin=asyncio.subprocess.PIPE, stdout=asyncio.subprocess.PIPE
    )
    try:
        yield encoder
    finally:
        with suppress(ProcessLookupError):
            encoder.kill()
        encoder.stdin.close()
        await encoder.stdout.read()
        await encoder.wait()


async def stream_av1(client, render):

    async def write_frames():
        loop = asyncio.get_running_loop()
        while True:
            started = loop.time()
            encoder.stdin.write(render())
            await encoder.stdin.drain()
            await asyncio.sleep(max(0, 1 / FPS - (loop.time() - started)))

    async with open_encoder() as encoder:
        writer = asyncio.create_task(write_frames())
        sender = asyncio.create_task(send_chunks(client, encoder.stdout))
        disconnected = asyncio.create_task(client.wait_closed())
        tasks = (writer, sender, disconnected)
        try:
            done, _ = await asyncio.wait(tasks, return_when=asyncio.FIRST_COMPLETED)
            if disconnected not in done:
                for task in done:
                    task.result()
        finally:
            for task in tasks:
                task.cancel()
            await asyncio.gather(*tasks, return_exceptions=True)
