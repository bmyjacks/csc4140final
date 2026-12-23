"""Read viewer commands once per connection, independent of video generation."""

import json

from websockets.exceptions import ConnectionClosed


async def viewer_messages(client):
    try:
        async for raw in client:
            if not isinstance(raw, str):
                continue
            try:
                message = json.loads(raw)
            except (ValueError, RecursionError):
                continue
            if isinstance(message, dict):
                yield message
    except ConnectionClosed:
        return
