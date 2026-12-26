"""Navigation state, camera command encoding and upstream session turnover."""

import json
import unittest
from unittest.mock import AsyncMock, MagicMock, patch

import msgspec.msgpack

from server.lingbot.protocol import FRAME_BYTES, camera_event, decode_message

from .__main__ import SessionBusy, receive_batch, relay_frames
from .navigation import Navigation


class NavigationTests(unittest.IsolatedAsyncioTestCase):
    async def test_generation_time_excludes_output_pacing_and_preserves_rgb(self):
        upstream, client = AsyncMock(), AsyncMock()
        stats = {"type": "chunk_stats", "chunk_total_ms": 1400}
        rgb = bytes(FRAME_BYTES)
        upstream.recv.side_effect = [
            msgspec.msgpack.encode({**stats, "scheduler_forward_ms": value})
            for value in (None, -1, float("nan"), 823)
        ] + [
            msgspec.msgpack.encode(
                {
                    "type": "frame_batch_header",
                    "num_frames": 1,
                    "content_type": "application/x-raw-rgb",
                    "total_size": len(rgb),
                }
            ),
            rgb,
        ]
        frames, final = await receive_batch(upstream, client)
        self.assertTrue(final)
        self.assertEqual(frames, [rgb])
        client.send.assert_awaited_once()
        self.assertEqual(
            json.loads(client.send.await_args.args[0]),
            {"type": "chunk-stats", "generationMs": 823},
        )

    def test_helm_overrides_script_until_release(self):
        nav = Navigation("pelagos")

        def sample():
            event = decode_message(camera_event(2, nav.sample()))
            return event["payload"]["transitions"][0]["actions"]

        self.assertEqual(sample(), ["w", "d"])
        nav.receive({"type": "helm", "active": True, "actions": ["S", "A"]})
        self.assertEqual(sample(), ["s", "j"])
        for keys in (["Q"], ["A", "D"], ["W", "S"], ["A", "A"], "W", [None]):
            nav.receive({"type": "helm", "active": True, "actions": keys})
            self.assertEqual(sample(), ["s", "j"])
        nav.receive({"type": "helm", "active": True, "actions": ["D"]})
        nav.receive({"type": "helm", "active": True, "actions": []})
        self.assertEqual(sample(), ["l"])
        self.assertEqual(sample(), [])
        nav.receive({"type": "helm", "active": False})
        self.assertEqual(sample(), ["w", "d"])

    def test_held_helm_keys_reach_lingbot_until_neutral(self):
        nav = Navigation("pelagos")
        for key, action in zip("WASD", "wjsl"):
            nav.receive({"type": "helm", "active": True, "actions": [key]})
            for chunk in (1, 2):
                event = decode_message(camera_event(chunk, nav.sample()))
                self.assertEqual(event["kind"], "camera_actions")
                self.assertEqual(event["payload"]["mode"], "state")
                self.assertEqual(
                    event["payload"]["transitions"][0]["actions"], [action]
                )
            nav.receive({"type": "helm", "active": True, "actions": []})
            event = decode_message(camera_event(3, nav.sample()))
            self.assertEqual(event["payload"]["transitions"][0]["actions"], [])

    def test_sector_rotation_and_revisits(self):
        nav = Navigation("ember-rift")
        nav.receive({"type": "helm", "active": True, "actions": ["W"]})
        for number in (0, -1, False, "2", 1.5, 2**31):
            nav.receive({"type": "sector", "number": number})
            self.assertEqual(nav.number, 1)
        for i, scene in enumerate(("pelagos", "lumen-shoal", "ember-rift"), 2):
            nav.receive({"type": "sector", "number": i})
            self.assertEqual(nav.scene, scene)
            self.assertIsNone(nav.sample())

    async def test_switch_retries_busy_model_without_reopening_encoder(self):
        nav = Navigation("pelagos")
        client = AsyncMock()
        requests = {"initial": b"custom", "lumen-shoal": b"next"}
        sessions = []

        async def visit(_client, _url, request, *_):
            sessions.append(request)
            if len(sessions) == 1:
                nav.receive({"type": "sector", "number": 2})
            elif len(sessions) == 2:
                raise SessionBusy
            return 1

        with (
            patch("server.relay.__main__.open_encoder", MagicMock()) as encoder,
            patch("server.relay.__main__.stream_visit", visit),
            patch("server.relay.__main__.asyncio.sleep", AsyncMock()),
        ):
            await relay_frames(client, "unused", requests, 2, nav)
        encoder.assert_called_once()
        self.assertEqual(sessions, [b"custom", b"next", b"next"])
        client.send.assert_awaited_once_with('{"type":"sector-loading"}')
