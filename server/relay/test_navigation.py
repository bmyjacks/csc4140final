"""Navigation state, camera command encoding and upstream session turnover."""

import unittest
from unittest.mock import AsyncMock, MagicMock, patch

from server.lingbot.protocol import camera_event, decode_message

from .__main__ import SessionBusy, relay_frames
from .navigation import Navigation


class NavigationTests(unittest.IsolatedAsyncioTestCase):
    def test_helm_overrides_script_until_release(self):
        nav = Navigation("pelagos")

        def sample():
            event = decode_message(camera_event(2, nav.sample()))
            return event["payload"]["transitions"][0]["actions"]

        self.assertEqual(sample(), ["W", "D"])
        nav.receive({"type": "helm", "active": True, "actions": ["S", "A"]})
        self.assertEqual(sample(), ["S", "A"])
        for keys in (["Q"], ["A", "D"], ["W", "S"], ["A", "A"], "W", [None]):
            nav.receive({"type": "helm", "active": True, "actions": keys})
            self.assertEqual(sample(), ["S", "A"])
        nav.receive({"type": "helm", "active": True, "actions": ["D"]})
        nav.receive({"type": "helm", "active": True, "actions": []})
        self.assertEqual(sample(), ["D"])
        self.assertEqual(sample(), [])
        nav.receive({"type": "helm", "active": False})
        self.assertEqual(sample(), ["W", "D"])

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
