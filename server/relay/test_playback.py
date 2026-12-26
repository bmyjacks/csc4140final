"""Adaptive playback and generation overlap."""

import asyncio
import unittest
from unittest.mock import AsyncMock, MagicMock, patch

from server.lingbot.protocol import FPS, camera_event

from .__main__ import stream_visit
from .navigation import Navigation
from .playback import MIN_FPS, RESERVE, PlaybackRate


class PlaybackTests(unittest.IsolatedAsyncioTestCase):
    def test_rate_tracks_delivery_and_rebuilds_reserve(self):
        rate = PlaybackRate()
        self.assertEqual(rate.interval, 1 / 12)
        for _ in range(30):
            rate.update(16, 1.2, 16 + RESERVE)
        self.assertAlmostEqual(rate.interval, 1.2 / 16)
        rate.update(16, 1.2, 16)
        self.assertGreater(rate.interval, 1.2 / 16)
        for _ in range(30):
            rate.update(16, 0.8, 16 + RESERVE)
        self.assertAlmostEqual(rate.interval, 1 / FPS)
        for _ in range(30):
            rate.update(16, 5, 16)
        self.assertEqual(rate.interval, 1 / MIN_FPS)

    async def test_split_chunks_prefetch_before_playback_finishes(self):
        connection = MagicMock()
        upstream = connection.__aenter__.return_value
        batches = iter([([1, 2], False), ([3], True), ([4, 5], True)])
        drawn = []

        async def receive(*args):
            batch = next(batches, None)
            if batch is None:
                await asyncio.Future()
            return batch

        async def present(frame):
            if frame == 1:
                upstream.send.assert_awaited_with(camera_event(1))
            drawn.append(frame)

        with (
            patch("server.relay.__main__.connect", return_value=connection),
            patch("server.relay.__main__.receive_batch", receive),
            patch("server.relay.__main__.asyncio.sleep", AsyncMock()),
        ):
            count = await stream_visit(
                AsyncMock(), "unused", b"init", 2, Navigation("pelagos"), 1, present
            )
        self.assertEqual(count, 2)
        self.assertEqual(drawn, [1, 2, 3, 4, 5])
        self.assertEqual(upstream.send.await_count, 2)

    async def test_sector_switch_discards_queued_frames(self):
        nav = Navigation("pelagos")
        drawn = []

        async def present(frame):
            drawn.append(frame)
            nav.receive({"type": "sector", "number": 2})

        with (
            patch("server.relay.__main__.connect", return_value=MagicMock()),
            patch("server.relay.__main__.receive_batch", return_value=([1, 2], True)),
            patch("server.relay.__main__.asyncio.sleep", AsyncMock()),
        ):
            await stream_visit(AsyncMock(), "unused", b"init", None, nav, 1, present)
        self.assertEqual(drawn, [1])

    async def test_reader_failure_reaches_player(self):
        with (
            patch("server.relay.__main__.connect", return_value=MagicMock()),
            patch("server.relay.__main__.receive_batch", side_effect=ValueError("bad")),
            self.assertRaisesRegex(ValueError, "bad"),
        ):
            nav = Navigation("pelagos")
            await stream_visit(
                AsyncMock(), "unused", b"init", None, nav, 1, AsyncMock()
            )
