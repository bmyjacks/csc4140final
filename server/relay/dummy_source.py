"""Serve synthetic RGB24 frames using the LingBot WebSocket protocol."""

import argparse
import asyncio
from http import HTTPStatus

import msgspec.msgpack
from websockets.asyncio.server import serve
from websockets.exceptions import ConnectionClosed

from server.lingbot.protocol import (
    FRAMES_PER_REQUEST,
    HEIGHT,
    WIDTH,
    camera_event,
    decode_message,
)

from .navigation import valid_actions

ROUTE = "/v1/realtime_video/generate"
HELM_KEYS = {"w": "W", "s": "S", "j": "A", "l": "D"}


async def send_batch(connection, frames, *, split):
    payload = b"".join(frames)
    header = {
        "type": "frame_batch_header" if split else "frame_batch",
        "content_type": "application/x-raw-rgb",
        "format": "rgb24",
        "width": WIDTH,
        "height": HEIGHT,
        "num_frames": len(frames),
        "total_size": len(payload),
        "is_final_frame_batch": split,
    }
    if not split:
        header["payload"] = payload
    await connection.send(msgspec.msgpack.encode(header))
    if split:
        await connection.send(payload)


async def run(port, frames, delay):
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
                or request.get("realtime_output_format") != "raw"
            ):
                raise ValueError("Expected a LingBot raw init request")
            chunks = request.get("max_chunks")
            if chunks is not None and (type(chunks) is not int or chunks < 1):
                raise ValueError("Expected a positive max_chunks")

            half = len(frames) // 2
            chunk = 0
            while chunks is None or chunk < chunks:
                chunk += 1
                await asyncio.sleep(delay)
                await send_batch(connection, frames[:half], split=False)
                await send_batch(connection, frames[half:], split=True)
                if chunks is None or chunk < chunks:
                    event = decode_message(await connection.recv())
                    try:
                        actions = event["payload"]["transitions"][0]["actions"]
                    except (KeyError, TypeError, IndexError) as exc:
                        raise ValueError("Missing camera actions") from exc
                    if event == decode_message(camera_event(chunk)):
                        continue
                    if not isinstance(actions, list) or any(
                        not isinstance(key, str) or key not in HELM_KEYS
                        for key in actions
                    ):
                        raise ValueError("Expected LingBot movement and yaw controls")
                    keys = [HELM_KEYS[key] for key in actions]
                    if not valid_actions(keys) or event != decode_message(
                        camera_event(chunk, keys)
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

    async with serve(
        generate,
        "127.0.0.1",
        port,
        process_request=route,
        compression=None,
        max_size=8 * 1024 * 1024,
    ):
        print(f"Dummy source: ws://127.0.0.1:{port}{ROUTE}", flush=True)
        await asyncio.Future()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--port", type=int, default=30000)
    parser.add_argument("--delay", type=float, default=0, help="Seconds per generation")
    args = parser.parse_args()
    # A moving bright stripe makes interrupted playback easy to see.
    stripe = WIDTH // FRAMES_PER_REQUEST
    frames = []
    for i in range(FRAMES_PER_REQUEST):
        row = bytearray(b"\x13\x28\x48" * WIDTH)
        row[i * stripe * 3 : (i + 1) * stripe * 3] = b"\x52\xed\xd6" * stripe
        frames.append(bytes(row) * HEIGHT)
    try:
        asyncio.run(run(args.port, frames, args.delay))
    except KeyboardInterrupt:
        pass


if __name__ == "__main__":
    main()
