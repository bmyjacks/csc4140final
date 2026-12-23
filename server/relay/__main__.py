"""Stream UTC clock or LingBot frames to WebSocket clients."""

import argparse
import asyncio
import logging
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
    FPS,
    FRAME_BYTES,
    FRAMES_PER_REQUEST,
    SIZE,
    WS_URL,
    camera_event,
    decode_message,
    init_message,
    split_rgb_batch,
)
from server.lingbot.scenes import add_scene_arguments, starting_scene

from .av1 import PENDING, open_encoder, read_time_base, send_packet, stream_header
from .clock import stream_clock
from .inputs import viewer_messages
from .sfx import FEATURES as SFX_FEATURES
from .sfx import SfxRelay

LOG = logging.getLogger(__name__)
MAX_BATCH_SIZE = FRAMES_PER_REQUEST * FRAME_BYTES + 64 * 1024


async def receive_batch(upstream, timeout=BATCH_TIMEOUT):
    async with asyncio.timeout(timeout):
        while True:
            raw = await upstream.recv()
            if isinstance(raw, str):
                continue
            message = decode_message(raw)
            kind = message.get("type")
            if kind == "error":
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


async def relay_frames(client, ws_url, request, chunks):
    loop = asyncio.get_running_loop()
    async with (
        connect(
            ws_url,
            proxy=None,
            compression=None,
            max_size=MAX_BATCH_SIZE,
            max_queue=2,
            ping_timeout=COLD_START_TIMEOUT,
        ) as upstream,
        open_encoder() as encoder,
    ):
        await upstream.send(request)
        time_base = None
        chunk = 0
        pending = asyncio.create_task(receive_batch(upstream, COLD_START_TIMEOUT))
        try:
            while pending:
                frames, final = await pending
                if final:
                    chunk += 1
                    if chunks is None or chunk < chunks:
                        await upstream.send(camera_event(chunk))
                # Prefetch one batch while the current one plays.
                pending = (
                    None
                    if chunk == chunks
                    else asyncio.create_task(receive_batch(upstream))
                )
                for frame in frames:
                    started = loop.time()
                    # Zero lookahead: read one packet per input, never during generation.
                    encoder.stdin.write(frame)
                    await encoder.stdin.drain()
                    if time_base is None:
                        time_base = await read_time_base(encoder.stdout)
                    await send_packet(client, encoder.stdout, time_base)
                    await asyncio.sleep(max(0, 1 / FPS - (loop.time() - started)))
                if pending and not pending.done():
                    # Suppress brief batch gaps without delaying the next frame.
                    done, _ = await asyncio.wait([pending], timeout=1)
                    if not done:
                        await client.send(PENDING)
        finally:
            if pending:
                pending.cancel()
                await asyncio.gather(pending, return_exceptions=True)


async def receive_lingbot_input(client, sfx):
    async for message in viewer_messages(client):
        if sfx is not None and message.get("type") == "sfx":
            await sfx.submit(client, message)


def lingbot_handler(ws_url, request, chunks, sfx=None):
    active = asyncio.Lock()
    header = stream_header(
        "LingBot",
        first_frame_timeout=COLD_START_TIMEOUT,
        frame_timeout=BATCH_TIMEOUT,
        features=SFX_FEATURES if sfx is not None else [],
    )

    async def handle(client):
        if active.locked():
            await client.close(code=1013, reason="Relay already has a frame client")
            return
        async with active:
            await client.send(header)
            relay = asyncio.create_task(relay_frames(client, ws_url, request, chunks))
            reader = asyncio.create_task(receive_lingbot_input(client, sfx))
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
            seed = path.read_bytes()
        except OSError as exc:
            parser.error(f"Could not read seed image: {exc}")
        request = init_message(seed, prompt, args.chunks)
        handler = lingbot_handler(args.ws_url, request, args.chunks, sfx)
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
