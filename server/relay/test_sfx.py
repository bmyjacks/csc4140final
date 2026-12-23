"""Exercise optional SFX over the LingBot viewer connection without a GPU."""

import asyncio
import json
import threading
import unittest
from unittest.mock import patch

from websockets.asyncio.client import connect
from websockets.asyncio.server import serve

from .__main__ import lingbot_handler
from .sfx import CLIP_HEADER, CLIP_TAG, SfxRelay


class LingBotSoundTests(unittest.IsolatedAsyncioTestCase):
    async def viewer(self, sfx=None):
        self.frames = asyncio.Queue()

        async def stream(client, *_):
            while True:
                await client.send(await self.frames.get())

        self.enterContext(patch("server.relay.__main__.relay_frames", stream))
        handler = lingbot_handler("unused", b"", None, sfx)
        server = await self.enterAsyncContext(serve(handler, "127.0.0.1", 0))
        port = server.sockets[0].getsockname()[1]
        return await self.enterAsyncContext(
            connect(f"ws://127.0.0.1:{port}/frames", proxy=None)
        )

    async def test_video_only(self):
        async with asyncio.timeout(5):
            client = await self.viewer()
            self.assertEqual(json.loads(await client.recv())["features"], [])
            await client.send('{"type":"sfx","id":1,"prompt":"alarm"}')
            await self.frames.put(b"video")
            self.assertEqual(await client.recv(), b"video")

    async def test_sound_during_video_and_retry(self):
        async with asyncio.timeout(5):
            client = await self.viewer(SfxRelay("http://localhost:30002/sfx"))
            self.assertEqual(json.loads(await client.recv())["features"], ["sfx"])
            await client.send("invalid")
            await client.send(b"ignored")
            await client.send('{"type":"sfx","id":1,"prompt":" "}')
            self.assertEqual(json.loads(await client.recv())["id"], 1)
            with patch("server.relay.sfx.generate_clip", side_effect=OSError):
                await client.send('{"type":"sfx","id":2,"prompt":"alarm"}')
                error = json.loads(await client.recv())
                self.assertEqual((error["type"], error["id"]), ("sfx-error", 2))

            ready = threading.Event()

            def generate(*_):
                ready.wait(timeout=5)
                return b"OggS"

            with patch("server.relay.sfx.generate_clip", generate):
                await client.send('{"type":"sfx","id":3,"prompt":"alarm"}')
                await client.send('{"type":"sfx","id":4,"prompt":"door"}')
                busy = json.loads(await client.recv())
                self.assertEqual(busy["id"], 4)
                self.assertIn("busy", busy["message"])
                await self.frames.put(b"video during inference")
                self.assertEqual(await client.recv(), b"video during inference")
                ready.set()
                self.assertEqual(
                    await client.recv(), CLIP_HEADER.pack(CLIP_TAG, 3) + b"OggS"
                )
