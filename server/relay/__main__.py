"""Stream UTC clock or LingBot frames to WebSocket clients."""

import argparse
import asyncio
import logging
from http import HTTPStatus
from io import BytesIO
from pathlib import Path
from urllib.parse import urlsplit

from PIL import Image, features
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

from .clock import encode_avif, stream_clock

LOG = logging.getLogger(__name__)
MAX_FRAME_SIZE = 8 * 1024 * 1024
MAX_BATCH_SIZE = FRAMES_PER_REQUEST * MAX_FRAME_SIZE + 64 * 1024


def webp_to_avif(frame: bytes) -> bytes:
    with Image.open(BytesIO(frame), formats=("WEBP",)) as image:
        return encode_avif(image, quality=85, speed=10, subsampling="4:4:4")


async def receive(upstream):
    try:
        return await asyncio.wait_for(upstream.recv(), timeout=300)
    except TimeoutError as exc:
        raise TimeoutError("LingBot sent no message for 300 seconds") from exc


async def relay_frames(client, ws_url, request, chunks, *, avif=False):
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
                    if avif:
                        frame = await asyncio.to_thread(webp_to_avif, frame)
                        if len(frame) > MAX_FRAME_SIZE:
                            raise ValueError("Encoded AVIF frame exceeds 8 MiB")
                    await client.send(frame)
                    await asyncio.sleep(max(0, 1 / FPS - (loop.time() - started)))
            LOG.info("Sent chunk %d/%d (%d frames)", chunk, chunks, frame_count)


def lingbot_handler(ws_url, request, chunks, *, avif=False):
    active = asyncio.Lock()

    async def handle(client):
        if active.locked():
            await client.close(code=1013, reason="Relay already has a frame client")
            return
        async with active:
            relay = asyncio.create_task(
                relay_frames(client, ws_url, request, chunks, avif=avif)
            )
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
        max_size=1024,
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
    parser.add_argument(
        "--format",
        choices=("webp", "avif"),
        help="Browser-facing frame format (time: AVIF only; LingBot: WebP by default)",
    )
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
    args = parser.parse_args()
    if args.mode == "time" and args.format == "webp":
        parser.error("time mode only supports AVIF frames")
    frame_format = args.format or ("avif" if args.mode == "time" else "webp")
    avif = frame_format == "avif"
    if avif and "avif" not in features.get_supported():
        parser.error("AVIF output requires a Pillow build with AVIF support")
    if args.mode == "lingbot":
        if args.chunks < 1:
            parser.error("--chunks must be at least 1")
        try:
            seed = args.seed.read_bytes()
        except OSError as exc:
            parser.error(f"Could not read seed image: {exc}")
        request = init_message(seed, args.prompt, args.size, args.chunks)
        handler = lingbot_handler(args.ws_url, request, args.chunks, avif=avif)
        source = f"LingBot at {args.ws_url}"
    else:
        handler = stream_clock
        source = "UTC clock"

    logging.basicConfig(
        level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s"
    )
    try:
        asyncio.run(
            run(args.port, handler, f"{source}, {frame_format.upper()}", args.origin)
        )
    except KeyboardInterrupt:
        pass


if __name__ == "__main__":
    main()
