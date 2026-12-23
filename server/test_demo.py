"""Exercise the demo lifecycle without starting GPU services or opening SSH."""

import io
import signal
import tarfile
import unittest
from contextlib import redirect_stdout
from unittest.mock import MagicMock, patch

from scripts.demo import package
from server import demo


class DemoTests(unittest.TestCase):
    def test_package_contains_runtime_and_scenes(self):
        with tarfile.open(fileobj=io.BytesIO(package())) as archive:
            names = archive.getnames()
        for path in (
            "server/demo.py",
            "server/cuda-runtime.sh",
            "server/relay/__main__.py",
            "server/lingbot/bloom.webp",
            "server/vlm/captions.py",
            "server/sfx/launch.sh",
        ):
            self.assertIn(path, names)
        self.assertTrue(all(name.startswith("server/") for name in names))

    def test_occupied_port_aborts_before_launch(self):
        with (
            patch.object(demo, "ready", return_value=True),
            patch("subprocess.Popen") as launch,
            self.assertRaisesRegex(RuntimeError, "30001"),
        ):
            demo.run("pelagos")
        launch.assert_not_called()

    def supervise(self, children, readable):
        with (
            patch.object(demo, "preflight"),
            patch.object(demo, "ready", return_value=True),
            patch.object(demo, "LOGS", MagicMock()),
            patch("subprocess.Popen", side_effect=children),
            patch(
                "select.select",
                side_effect=[([0] if r else [], [], []) for r in readable],
            ),
            patch("os.read", return_value=b""),
            patch("signal.signal"),
            patch("os.killpg") as kill,
            redirect_stdout(io.StringIO()),
        ):
            self.kill = kill
            demo.run("pelagos")

    def test_failure_rolls_back_started_groups(self):
        first = MagicMock(pid=42)
        first.poll.return_value = None
        second = MagicMock(pid=43, returncode=1)
        second.poll.return_value = 1
        with self.assertRaisesRegex(RuntimeError, "lingbot exited"):
            self.supervise([first, second], [False] * 3)
        self.kill.assert_any_call(42, signal.SIGTERM)
        self.kill.assert_any_call(43, signal.SIGTERM)
        first.wait.assert_called()

    def test_eof_stops_session_during_startup(self):
        child = MagicMock(pid=52)
        self.supervise([child], [False, True])
        self.kill.assert_any_call(52, signal.SIGTERM)
        child.wait.assert_called()
