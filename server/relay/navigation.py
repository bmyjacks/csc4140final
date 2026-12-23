"""Per-viewer navigation. Only the relay chooses model inputs and scene assets."""

from server.lingbot.scenes import SCENES


def valid_actions(keys):
    return (
        isinstance(keys, list)
        and len(keys) <= 2
        and all(k in ("W", "A", "S", "D") for k in keys)
        and sum(k in ("W", "S") for k in keys) <= 1
        and sum(k in ("A", "D") for k in keys) <= 1
    )


class Navigation:
    def __init__(self, first):
        self.first = first
        self.number = 1
        self.actions = None
        self.tap = None

    @property
    def scene(self):
        route = tuple(SCENES)
        return route[(route.index(self.first) + self.number - 1) % len(route)]

    def receive(self, message):
        if message.get("type") == "sector":
            number = message.get("number")
            if type(number) is int and 1 <= number < 2**31 and number != self.number:
                self.number = number
                self.actions = self.tap = None
        elif message.get("type") == "helm":
            if message.get("active") is False:
                self.actions = self.tap = None
                return
            keys = message.get("actions")
            if message.get("active") is not True or not valid_actions(keys):
                return
            self.actions = keys
            # Keep one brief tap even if keyup precedes the next model chunk.
            if keys:
                self.tap = keys

    def sample(self):
        actions = self.tap or self.actions
        self.tap = None
        return actions
