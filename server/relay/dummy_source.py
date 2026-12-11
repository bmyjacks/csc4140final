"""Serve prerecorded WebP frames using the LingBot WebSocket protocol."""

import argparse
import asyncio
from http import HTTPStatus
from pathlib import Path

import msgspec.msgpack
from websockets.asyncio.server import serve
from websockets.exceptions import ConnectionClosed

from server.lingbot.protocol import FRAMES_PER_REQUEST, decode_message, is_webp

FIXTURES = Path(__file__).resolve().parents[1] / "vlm" / "fixtures"
DEFAULT_FRAMES = [
    FIXTURES / "clear-stone-passage.webp",
    FIXTURES / "lava-blocked-passage.webp",
]
ROUTE = "/v1/realtime_video/generate"


async def send_batch(connection, frames, *, split):
    payload = b"".join(frames)
    header = {
        "type": "frame_batch_header" if split else "frame_batch",
        "content_type": "image/webp",
        "num_frames": len(frames),
        "total_size": len(payload),
        "payload_lengths": [len(frame) for frame in frames],
        "is_final_frame_batch": split,
    }
    if not split:
        header["payload"] = payload
    await connection.send(msgspec.msgpack.encode(header))
    if split:
        await connection.send(payload)


async def run(port, frames):
    def route(connection, request):
        if request.path != ROUTE:
            return connection.respond(
                HTTPStatus.NOT_FOUND, "Unknown generation route\n"
            )
        return None

    async def generate(connection):
        try:
            request = decode_message(await connection.recv())
            if (
                request.get("type") != "init"
                or request.get("num_frames") != FRAMES_PER_REQUEST
                or request.get("realtime_output_format") != "webp"
            ):
                raise ValueError("Expected a LingBot WebP init request")
            chunks = request.get("max_chunks")
            if type(chunks) is not int or chunks < 1:
                raise ValueError("Expected a positive max_chunks")

            half = len(frames) // 2
            for chunk in range(1, chunks + 1):
                await send_batch(connection, frames[:half], split=False)
                await send_batch(connection, frames[half:], split=True)
                if chunk < chunks:
                    event = decode_message(await connection.recv())
                    if (
                        event.get("kind") != "camera_actions"
                        or event.get("event_id") != chunk
                    ):
                        raise ValueError(
                            f"Expected camera action for chunk {chunk + 1}"
                        )
            await connection.wait_closed()
        except ConnectionClosed:
            pass
        except (TypeError, ValueError) as exc:
            await connection.send(
                msgspec.msgpack.encode({"type": "error", "message": str(exc)})
            )

    async with serve(generate, "127.0.0.1", port, process_request=route):
        print(f"Dummy source: ws://127.0.0.1:{port}{ROUTE}", flush=True)
        await asyncio.Future()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--port", type=int, default=30000)
    parser.add_argument(
        "frames", nargs="*", type=Path, help="WebP files to cycle through"
    )
    args = parser.parse_args()
    try:
        images = [path.read_bytes() for path in args.frames or DEFAULT_FRAMES]
    except OSError as exc:
        parser.error(f"Could not read frame: {exc}")
    if not all(map(is_webp, images)):
        parser.error("All dummy frames must be WebP files")
    frames = [images[index % len(images)] for index in range(FRAMES_PER_REQUEST)]
    try:
        asyncio.run(run(args.port, frames))
    except KeyboardInterrupt:
        pass


if __name__ == "__main__":
    main()
