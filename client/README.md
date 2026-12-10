# LingBot World Viewer

Run the mock relay with uv from the repository root:

```sh
cd client
uv run client
```

Open <http://127.0.0.1:8765> in a WebGPU-capable browser. The relay sends an animated test scene and a separate, changing Player State feed. The canvas fills the viewport and center-crops the scene as needed. Use the browser's fullscreen mode to hide its chrome.

Run `uv run client --port 8766` to use a different port. The mock relay listens only on loopback. To test from another laptop, run the relay on the remote machine and forward its port:

```sh
ssh -N -L 8765:127.0.0.1:8765 user@relay-host
```

Then open the same localhost URL on the laptop. For a hosted viewer, serve the page and both WebSocket routes on the same HTTPS origin.

## Browser-facing protocol

Both streams are server-to-browser WebSockets. The browser uses `ws:` on localhost and `wss:` when the page is served over HTTPS. It does not send application messages.

| Route           | Message                                                                                                                                             |
| --------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| `/frames`       | One complete WebP per binary message (up to 8 MiB and within the GPU's texture dimensions). Send frames at playback cadence.                        |
| `/player-state` | One complete JSON snapshot per text message. Send a snapshot on connect and repeat it at least once per second, even if the values haven't changed. |

```json
{ "hp": 82, "maxHp": 100, "stamina": 64, "maxStamina": 100, "playerLevel": 3 }
```

HP and Stamina are finite numbers between zero and their respective positive maxima. Player Level is a positive integer. If a feed closes or delivers no usable data for five seconds, the viewer preserves the last good data and reconnects that feed independently. Before the first valid snapshot, the HUD shows placeholders.

The relay currently supplies mock data. A live relay can unpack LingBot batches into individual WebP messages and forward Player State from its own source. If the server switches to NVENC video (for example, H.264), that needs a video transport and matching decoder rather than the WebP message format. The browser can check the exact codec configuration with WebCodecs, then pass decoded frames to WebGPU for display. GPU upscaling and frame interpolation are outside this prototype.
