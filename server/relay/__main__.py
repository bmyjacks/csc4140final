"""Stream UTC clock or LingBot frames to WebSocket clients."""

import argparse
import asyncio
import json
import logging
import math
import subprocess
from functools import partial
from http import HTTPStatus
from urllib.parse import urlsplit

from websockets.asyncio.client import connect
from websockets.asyncio.server import serve
from websockets.exceptions import WebSocketException

from server.lingbot.protocol import (
    BATCH_TIMEOUT,
    BATCH_TYPES,
    COLD_START_TIMEOUT,
    FRAME_BYTES,
    FRAMES_PER_REQUEST,
    SIZE,
    WS_URL,
    camera_event,
    decode_message,
    init_message,
    split_rgb_batch,
)
from server.lingbot.scenes import SCENES, add_scene_arguments, preset, starting_scene

from .av1 import PENDING, open_encoder, read_time_base, send_packet, stream_header
from .clock import stream_clock
from .inputs import viewer_messages
from .navigation import Navigation
from .playback import RESERVE, PlaybackRate
from .sfx import FEATURES as SFX_FEATURES
from .sfx import SfxRelay

LOG = logging.getLogger(__name__)
MAX_BATCH_SIZE = FRAMES_PER_REQUEST * FRAME_BYTES + 64 * 1024


class SessionBusy(ValueError):
    """SGLang can still be releasing the previous session after socket close."""


async def receive_batch(upstream, client, timeout=BATCH_TIMEOUT):
    async with asyncio.timeout(timeout):
        while True:
            raw = await upstream.recv()
            if isinstance(raw, str):
                continue
            message = decode_message(raw)
            kind = message.get("type")
            if kind == "chunk_stats":
                # SGLang measures generation before playback pacing and RGB writes.
                ms = message.get("scheduler_forward_ms")
                if type(ms) in (int, float) and math.isfinite(ms) and ms >= 0:
                    await client.send(
                        json.dumps({"type": "chunk-stats", "generationMs": round(ms)})
                    )
                continue
            if kind == "error":
                if (
                    message.get("content")
                    == "another realtime session is already active"
                ):
                    raise SessionBusy(message["content"])
                raise ValueError(f"LingBot returned an error: {message}")
            if kind not in BATCH_TYPES:
                continue
            payload = (
                await upstream.recv()
                if kind == "frame_batch_header"
                else message.get("payload")
            )
            return split_rgb_batch(message, payload), message.get(
                "is_final_frame_batch", True
            )


async def relay_frames(client, ws_url, requests, chunks, navigation):
    # Keep one encoder and timestamp sequence across model sessions.
    async with open_encoder() as encoder:
        time_base = None

        async def present(frame):
            nonlocal time_base
            encoder.stdin.write(frame)
            await encoder.stdin.drain()
            if time_base is None:
                time_base = await read_time_base(encoder.stdout)
            await send_packet(client, encoder.stdout, time_base)

        previous = 1
        while chunks is None or chunks > 0:
            number = navigation.number
            scene = navigation.scene
            request = requests["initial" if number == 1 else scene]
            if number != previous:
                await client.send('{"type":"sector-loading"}')
            LOG.info("Generating visit %d (%s)", number, scene)
            for attempt in range(5):
                try:
                    used = await stream_visit(
                        client, ws_url, request, chunks, navigation, number, present
                    )
                    break
                except SessionBusy:
                    if attempt == 4:
                        raise
                    await asyncio.sleep(0.25 * 2**attempt)
            if chunks is not None:
                chunks -= used
            if navigation.number == number:
                return
            previous = number


async def stream_visit(client, ws_url, request, chunks, navigation, number, present):
    async with connect(
        ws_url,
        proxy=None,
        compression=None,
        max_size=MAX_BATCH_SIZE,
        max_queue=2,
        ping_timeout=COLD_START_TIMEOUT,
    ) as upstream:
        await upstream.send(request)
        chunk = 0
        loop = asyncio.get_running_loop()
        rate = PlaybackRate()
        queue = asyncio.Queue(maxsize=FRAMES_PER_REQUEST + RESERVE)

        async def receive():
            nonlocal chunk
            started = None
            count = 0
            timeout = COLD_START_TIMEOUT
            try:
                while navigation.number == number:
                    frames, final = await receive_batch(upstream, client, timeout)
                    timeout = BATCH_TIMEOUT
                    if navigation.number != number:
                        break
                    arrived = loop.time()
                    count += len(frames)
                    for frame in frames:
                        await queue.put(frame)
                    if not final:
                        continue
                    chunk += 1
                    if chunk == chunks or navigation.number != number:
                        break
                    if started is not None:
                        rate.update(count, arrived - started, queue.qsize())
                    count = 0
                    started = loop.time()
                    await upstream.send(camera_event(chunk, navigation.sample()))
            except Exception:
                await queue.put(None)
                raise
            await queue.put(None)
            # Forward trailing chunk stats while the capped stream drains.
            if chunk == chunks:
                await receive_batch(upstream, client)

        reader = asyncio.create_task(receive())
        deadline = loop.time()
        try:
            while navigation.number == number:
                try:
                    async with asyncio.timeout(1):
                        frame = await queue.get()
                except TimeoutError:
                    await client.send(PENDING)
                    frame = await queue.get()
                if frame is None:
                    if chunk != chunks:
                        await reader
                    break
                if navigation.number != number:
                    break
                # Keep a monotonic cadence without racing to catch up after gaps.
                now = loop.time()
                if now - deadline > rate.interval / 4:
                    deadline = now
                await present(frame)
                deadline += rate.interval
                await asyncio.sleep(max(0, deadline - loop.time()))
        finally:
            reader.cancel()
            await asyncio.gather(reader, return_exceptions=True)
        return chunk


async def receive_lingbot_input(client, sfx, navigation):
    async for message in viewer_messages(client):
        if sfx is not None and message.get("type") == "sfx":
            await sfx.submit(client, message)
        else:
            navigation.receive(message)


def lingbot_handler(ws_url, requests, chunks, sfx=None, first="pelagos"):
    active = asyncio.Lock()
    header = stream_header(
        "LingBot",
        first_frame_timeout=COLD_START_TIMEOUT,
        frame_timeout=BATCH_TIMEOUT,
        features=["navigation", *(SFX_FEATURES if sfx is not None else ())],
        first_sector=first,
    )

    async def handle(client):
        if active.locked():
            await client.close(code=1013, reason="Relay already has a frame client")
            return
        async with active:
            await client.send(header)
            navigation = Navigation(first)
            relay = asyncio.create_task(
                relay_frames(client, ws_url, requests, chunks, navigation)
            )
            reader = asyncio.create_task(receive_lingbot_input(client, sfx, navigation))
            try:
                done, _ = await asyncio.wait(
                    (relay, reader), return_when=asyncio.FIRST_COMPLETED
                )
                for task in done:
                    await task
            except (OSError, EOFError, ValueError, WebSocketException) as exc:
                if not reader.done():
                    LOG.error("Frame relay failed: %s", str(exc) or type(exc).__name__)
                    await client.close(code=1011, reason="LingBot frame relay failed")
            finally:
                relay.cancel()
                reader.cancel()
                await asyncio.gather(relay, reader, return_exceptions=True)

    return handle


async def run(port, handler, source, origins):
    def route(connection, request):
        if urlsplit(request.path).path != "/frames":
            return connection.respond(HTTPStatus.NOT_FOUND, "Use WebSocket /frames\n")
        return None

    async with serve(
        handler,
        "127.0.0.1",
        port,
        process_request=route,
        compression=None,
        # A 1,000-character SFX prompt can contain escaped surrogate pairs.
        max_size=16 * 1024,
        max_queue=1,
        origins=[
            None,
            "http://127.0.0.1:8080",
            "http://localhost:8080",
            f"http://127.0.0.1:{port}",
            f"http://localhost:{port}",
            *origins,
        ],
    ):
        LOG.info("Listening on ws://127.0.0.1:%d/frames (%s)", port, source)
        await asyncio.Future()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--mode", choices=("time", "lingbot"), default="time")
    parser.add_argument("--port", type=int, default=8765)
    parser.add_argument(
        "--origin",
        action="append",
        default=[],
        help="Allow an additional viewer origin",
    )
    parser.add_argument("--ws-url", default=WS_URL)
    add_scene_arguments(parser)
    parser.add_argument("--size", choices=[SIZE], default=SIZE)
    parser.add_argument(
        "--chunks", type=int, help="Stop after this many LingBot chunks"
    )
    parser.add_argument(
        "--sfx-url", help="Enable generated sound effects with this HTTP endpoint"
    )
    args = parser.parse_args()
    if args.scene and args.mode != "lingbot":
        parser.error("--scene requires LingBot mode")
    try:
        encoders = subprocess.check_output(
            ["ffmpeg", "-hide_banner", "-encoders"], text=True, timeout=5
        )
    except (OSError, subprocess.SubprocessError):
        parser.error("AV1 output requires ffmpeg with the libaom-av1 encoder on PATH")
    if "libaom-av1" not in encoders.split():
        parser.error("AV1 output requires ffmpeg with the libaom-av1 encoder")
    sfx = None
    if args.sfx_url is not None:
        try:
            endpoint = urlsplit(args.sfx_url)
            _ = endpoint.port
        except ValueError as exc:
            parser.error(f"Invalid --sfx-url: {exc}")
        if endpoint.scheme not in ("http", "https") or not endpoint.hostname:
            parser.error("--sfx-url must be an absolute HTTP(S) URL")
        if "libopus" not in encoders.split():
            parser.error("SFX output requires ffmpeg with the libopus encoder")
        sfx = SfxRelay(args.sfx_url)
    if args.mode == "lingbot":
        if args.chunks is not None and args.chunks < 1:
            parser.error("--chunks must be at least 1")
        path, prompt = starting_scene(args)
        try:
            requests = {"initial": init_message(path.read_bytes(), prompt, args.chunks)}
            for name in SCENES:
                seed, prompt = preset(name)
                requests[name] = init_message(seed.read_bytes(), prompt, args.chunks)
        except OSError as exc:
            parser.error(f"Could not read seed image: {exc}")
        handler = lingbot_handler(
            args.ws_url, requests, args.chunks, sfx, args.scene or "pelagos"
        )
        source = f"LingBot at {args.ws_url}, AV1"
    else:
        handler = partial(stream_clock, audio="libopus" in encoders, sfx=sfx)
        source = "UTC clock, AV1"

    logging.basicConfig(
        level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s"
    )
    try:
        asyncio.run(run(args.port, handler, source, args.origin))
    except KeyboardInterrupt:
        pass


if __name__ == "__main__":
    main()
