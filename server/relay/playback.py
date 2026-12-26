"""Pace live LingBot frames using completed chunks, excluding cold start."""

from server.lingbot.protocol import FPS

RESERVE = 6
MIN_FPS = 8


class PlaybackRate:
    def __init__(self):
        self.interval = self.estimate = 1 / 12

    def update(self, frames, elapsed, queued):
        # Smooth delivery jitter and limit the impact of a single long stall.
        sample = min(1 / MIN_FPS, max(1 / FPS, elapsed / frames))
        self.estimate += 0.4 * (sample - self.estimate)
        # Build a small reserve gradually, without delaying the first frame.
        missing = max(0, min(RESERVE, frames + RESERVE - queued))
        target = self.estimate * (1 + 0.08 * missing / RESERVE)
        self.interval = min(1 / MIN_FPS, target)
