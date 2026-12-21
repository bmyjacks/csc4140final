"""Verify the startup presets without a running model."""

import argparse
import unittest
from io import BytesIO
from pathlib import Path

from PIL import Image

from server.lingbot.protocol import HEIGHT, WIDTH, decode_message, init_message
from server.lingbot.scenes import add_scene_arguments, starting_scene


def parse_scene(*options):
    parser = argparse.ArgumentParser()
    add_scene_arguments(parser)
    return starting_scene(parser.parse_args(options))


class SceneTests(unittest.TestCase):
    def test_preset_requests(self):
        self.assertEqual(parse_scene(), parse_scene("--scene", "pelagos"))
        for scene, filename, subject in [
            ("pelagos", "blue.webp", "blue planet"),
            ("lumen-shoal", "bloom.webp", "jellyfish"),
            ("ember-rift", "red.webp", "red emission nebulae"),
        ]:
            with self.subTest(scene=scene):
                path, prompt = parse_scene("--scene", scene)
                self.assertEqual(path.name, filename)
                init = decode_message(init_message(path.read_bytes(), prompt, None))
                self.assertIn(subject, init["prompt"])
                self.assertEqual(init["realtime_output_format"], "raw")
                with Image.open(BytesIO(init["first_frame"])) as seed:
                    seed.load()
                    self.assertEqual(seed.size, (WIDTH, HEIGHT))

    def test_overrides_are_independent(self):
        options = ("--scene", "ember-rift")
        seed, prompt = parse_scene(*options)
        self.assertEqual(
            parse_scene(*options, "--seed", "custom.png"),
            (Path("custom.png"), prompt),
        )
        self.assertEqual(parse_scene(*options, "--prompt", "custom"), (seed, "custom"))
