"""Serve the WebGPU viewer and two independent mock game streams."""

import argparse
import asyncio
import json
from http import HTTPStatus
from io import BytesIO
from pathlib import Path
from random import Random
from urllib.parse import urlsplit

from PIL import Image, ImageDraw
from websockets.asyncio.server import serve
from websockets.exceptions import ConnectionClosed

WEB_ROOT = Path(__file__).resolve().with_name("web")
FPS = 16
WIDTH, HEIGHT = 832, 480
HORIZON = 288
ASSETS = {
    "/": ("index.html", "text/html"),
    "/style.css": ("style.css", "text/css"),
    "/viewer.js": ("viewer.js", "text/javascript"),
    "/renderer.js": ("renderer.js", "text/javascript"),
}
STREAMS = {"/frames", "/player-state"}


def mock_frames():
    """Build a looping low-poly scene so frame changes are easy to see."""
    background = Image.new("RGB", (WIDTH, HEIGHT))
    draw = ImageDraw.Draw(background)
    for y in range(HORIZON):
        t = y / HORIZON
        color = (int(17 + 99 * t**2), int(28 + 35 * t), int(55 + 20 * t))
        draw.line((0, y, WIDTH, y), fill=color)

    stars = Random(44)
    for _ in range(100):
        x, y = stars.randrange(WIDTH), stars.randrange(170)
        draw.point((x, y), fill=stars.choice(("#617082", "#425575", "#9297a5")))
    draw.ellipse((367, 99, 465, 197), fill="#f9b58b")

    ridges = [
        (
            "#52435f",
            [
                (0, 211),
                (100, 164),
                (196, 235),
                (269, 204),
                (346, 257),
                (430, 223),
                (490, 246),
                (601, 161),
                (665, 218),
                (734, 186),
                (832, 220),
            ],
        ),
        (
            "#393447",
            [
                (0, 224),
                (77, 211),
                (125, 243),
                (216, 226),
                (310, 272),
                (416, 285),
                (492, 256),
                (578, 235),
                (642, 250),
                (724, 211),
                (832, 239),
            ],
        ),
        (
            "#292938",
            [
                (0, 262),
                (95, 242),
                (187, 267),
                (284, 270),
                (416, 288),
                (485, 279),
                (644, 266),
                (766, 244),
                (832, 245),
            ],
        ),
    ]
    for color, points in ridges:
        draw.polygon([*points, (WIDTH, HEIGHT), (0, HEIGHT)], fill=color)
    draw.polygon(
        [(0, 298), (416, HORIZON), (WIDTH, 298), (WIDTH, HEIGHT), (0, HEIGHT)],
        fill="#45343e",
    )
    draw.polygon([(416, HORIZON), (730, HEIGHT), (102, HEIGHT)], fill="#202737")
    draw.line([(416, HORIZON), (102, HEIGHT)], fill="#a36b65", width=2)
    draw.line([(416, HORIZON), (730, HEIGHT)], fill="#a36b65", width=2)

    frames = []
    for index in range(FPS * 3):
        image = background.copy()
        draw = ImageDraw.Draw(image)
        for marker in range(9):
            depth = (marker + index / (FPS * 3)) / 8
            near = depth + 0.055
            top = HORIZON + (HEIGHT - HORIZON) * depth**2
            bottom = HORIZON + (HEIGHT - HORIZON) * near**2
            draw.polygon(
                [
                    (416 - 4 * depth, top),
                    (416 + 4 * depth, top),
                    (416 + 4 * near, bottom),
                    (416 - 4 * near, bottom),
                ],
                fill="#e8caaa",
            )
        with BytesIO() as output:
            image.save(output, format="WEBP", quality=82, method=0)
            frames.append(output.getvalue())
    return frames


async def run(port):
    frames = mock_frames()
    assets = {
        route: ((WEB_ROOT / file).read_text(encoding="utf-8"), content_type)
        for route, (file, content_type) in ASSETS.items()
    }
    loop = asyncio.get_running_loop()
    started = loop.time()

    def serve_http(connection, request):
        path = urlsplit(request.path).path
        if path in STREAMS:
            return None
        if path not in assets:
            return connection.respond(HTTPStatus.NOT_FOUND, "Not found\n")
        body, content_type = assets[path]
        response = connection.respond(HTTPStatus.OK, body)
        response.headers["Content-Type"] = f"{content_type}; charset=utf-8"
        response.headers["Cache-Control"] = "no-store"
        return response

    async def stream(connection):
        frames_route = urlsplit(connection.request.path).path == "/frames"
        try:
            while True:
                elapsed = loop.time() - started
                if frames_route:
                    await connection.send(frames[int(elapsed * FPS) % len(frames)])
                    await asyncio.sleep(1 / FPS)
                else:
                    tick = int(elapsed)
                    await connection.send(
                        json.dumps(
                            {
                                "hp": 100 - tick % 8 * 6,
                                "maxHp": 100,
                                "stamina": 100 - tick % 10 * 9,
                                "maxStamina": 100,
                                "playerLevel": 1 + tick // 30,
                            }
                        )
                    )
                    await asyncio.sleep(1)
        except ConnectionClosed:
            pass

    async with serve(
        stream,
        "127.0.0.1",
        port,
        process_request=serve_http,
        compression=None,
        origins=[f"http://127.0.0.1:{port}", f"http://localhost:{port}"],
        max_size=1024,
        max_queue=1,
    ):
        print(f"Mock viewer: http://127.0.0.1:{port}", flush=True)
        await asyncio.Future()


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--port", type=int, default=8765)
    args = parser.parse_args()
    try:
        asyncio.run(run(args.port))
    except KeyboardInterrupt:
        pass
