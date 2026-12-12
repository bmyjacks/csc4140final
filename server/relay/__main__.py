"""Stream UTC clock or LingBot frames to WebSocket clients."""

import argparse
import asyncio
import logging
import subprocess
from functools import partial
from http import HTTPStatus
from pathlib import Path
from urllib.parse import urlsplit

from websockets.asyncio.client import connect
from websockets.asyncio.server import serve
from websockets.exceptions import WebSocketException

from server.lingbot.protocol import (
    BATCH_TYPES,
    FPS,
    FRAMES_PER_REQUEST,
    PROMPT,
    SEED,
    SIZE,
    WS_URL,
    camera_event,
    decode_message,
    extract_webp_frames,
    init_message,
    is_webp,
    split_webp_batch,
)

from .clock import stream_clock
from .sfx import SfxRelay

LOG = logging.getLogger(__name__)
MAX_FRAME_SIZE = 8 * 1024 * 1024
MAX_BATCH_SIZE = FRAMES_PER_REQUEST * MAX_FRAME_SIZE + 64 * 1024


async def receive(upstream):
    try:
        return await asyncio.wait_for(upstream.recv(), timeout=300)
    except TimeoutError as exc:
        raise TimeoutError("LingBot sent no message for 300 seconds") from exc


async def relay_frames(client, ws_url, request, chunks):
    loop = asyncio.get_running_loop()
    async with connect(
        ws_url,
        proxy=None,
        compression=None,
        max_size=MAX_BATCH_SIZE,
        max_queue=2,
        ping_timeout=300,
    ) as upstream:
        await upstream.send(request)
        LOG.info("Started LingBot generation (%d chunks)", chunks)
        for chunk in range(1, chunks + 1):
            frame_count = 0
            chunk_complete = False
            while not chunk_complete:
                raw = await receive(upstream)
                if isinstance(raw, str):
                    continue
                message = decode_message(raw)
                kind = message.get("type")
                if kind == "error":
                    raise ValueError(f"LingBot returned an error: {message}")
                if kind in BATCH_TYPES:
                    payload = (
                        await receive(upstream)
                        if kind == "frame_batch_header"
                        else message.get("payload")
                    )
                    frames = split_webp_batch(message, payload)
                    chunk_complete = message.get("is_final_frame_batch", True)
                else:
                    frames = extract_webp_frames(message)
                    chunk_complete = kind in ("chunk_done", "done") or (
                        bool(frames) and frame_count + len(frames) >= FRAMES_PER_REQUEST
                    )
                if any(
                    not is_webp(frame) or len(frame) > MAX_FRAME_SIZE
                    for frame in frames
                ):
                    raise ValueError(
                        "LingBot returned an invalid or oversized WebP frame"
                    )
                frame_count += len(frames)
                if chunk_complete:
                    if not frame_count:
                        raise ValueError(
                            f"LingBot chunk {chunk} ended without WebP frames"
                        )
                    # Start the next chunk while the client plays the tail of this one.
                    if chunk < chunks:
                        await upstream.send(camera_event(chunk))
                for frame in frames:
                    started = loop.time()
                    await client.send(frame)
                    await asyncio.sleep(max(0, 1 / FPS - (loop.time() - started)))
            LOG.info("Sent chunk %d/%d (%d frames)", chunk, chunks, frame_count)


def lingbot_handler(ws_url, request, chunks):
    active = asyncio.Lock()

    async def handle(client):
        if active.locked():
            await client.close(code=1013, reason="Relay already has a frame client")
            return
        async with active:
            relay = asyncio.create_task(relay_frames(client, ws_url, request, chunks))
            disconnected = asyncio.create_task(client.wait_closed())
            try:
                done, _ = await asyncio.wait(
                    (relay, disconnected), return_when=asyncio.FIRST_COMPLETED
                )
                if relay in done:
                    await relay
            except (OSError, ValueError, WebSocketException) as exc:
                if not disconnected.done():
                    LOG.error("Frame relay failed: %s", str(exc) or type(exc).__name__)
                    await client.close(code=1011, reason="LingBot frame relay failed")
            finally:
                relay.cancel()
                disconnected.cancel()
                await asyncio.gather(relay, disconnected, return_exceptions=True)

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
    parser.add_argument("--seed", type=Path, default=SEED)
    parser.add_argument("--prompt", default=PROMPT)
    parser.add_argument("--size", default=SIZE)
    parser.add_argument("--chunks", type=int, default=1)
    parser.add_argument(
        "--sfx-url", help="Enable SFX in time mode with this HTTP endpoint"
    )
    args = parser.parse_args()
    if args.mode == "lingbot":
        if args.sfx_url is not None:
            parser.error("--sfx-url requires time mode")
        if args.chunks < 1:
            parser.error("--chunks must be at least 1")
        try:
            seed = args.seed.read_bytes()
        except OSError as exc:
            parser.error(f"Could not read seed image: {exc}")
        request = init_message(seed, args.prompt, args.size, args.chunks)
        handler = lingbot_handler(args.ws_url, request, args.chunks)
        source = f"LingBot at {args.ws_url}, WEBP"
    else:
        try:
            encoders = subprocess.check_output(
                ["ffmpeg", "-hide_banner", "-encoders"], text=True, timeout=5
            )
        except (OSError, subprocess.SubprocessError):
            parser.error(
                "AV1 output requires ffmpeg with the libaom-av1 encoder on PATH"
            )
        if "libaom-av1" not in encoders.split():
            parser.error("AV1 output requires ffmpeg with the libaom-av1 encoder")
        handler = stream_clock
        if args.sfx_url is not None:
            try:
                endpoint = urlsplit(args.sfx_url)
            except ValueError as exc:
                parser.error(f"Invalid --sfx-url: {exc}")
            if endpoint.scheme not in ("http", "https") or not endpoint.hostname:
                parser.error("--sfx-url must be an absolute HTTP(S) URL")
            if "libopus" not in encoders.split():
                parser.error("SFX output requires ffmpeg with the libopus encoder")
            handler = partial(stream_clock, sfx=SfxRelay(args.sfx_url))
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
