"""Starting images and prompts shared by the relay and LingBot smoke test."""

from pathlib import Path

SCENES = {
    "pelagos": (
        "blue.webp",
        "Outer space, a blue planet and distant stars, slow orbital motion, unobstructed view.",
    ),
    "lumen-shoal": (
        "bloom.webp",
        (
            "Deep space, a shoal of luminous blue jellyfish drifting among purple nebulae, "
            "slow forward camera, unobstructed view."
        ),
    ),
    "ember-rift": (
        "red.webp",
        (
            "Interstellar dust and vivid red emission nebulae, distant stars, "
            "slow forward camera, unobstructed view."
        ),
    ),
}


def add_scene_arguments(parser):
    parser.add_argument(
        "--scene", choices=SCENES, help="LingBot starting scene (default: pelagos)"
    )
    parser.add_argument("--seed", type=Path, help="Override the starting image")
    parser.add_argument("--prompt", help="Override the starting prompt")


def starting_scene(args):
    path, prompt = preset(args.scene or "pelagos")
    seed = args.seed or path
    return seed, prompt if args.prompt is None else args.prompt


def preset(scene):
    filename, prompt = SCENES[scene]
    return Path(__file__).with_name(filename), prompt
