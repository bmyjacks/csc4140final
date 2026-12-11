# LingBot World Viewer

To run the viewer locally, run this from the repository root:

```sh
uv run python -m http.server 8080 --bind 127.0.0.1 --directory client/src/client/web
```

Open <http://127.0.0.1:8080> in a WebGPU-capable browser. The viewer shows
**NO FRAMES** until the [central relay](../README.md#test-the-frame-relay-locally)
delivers a frame. The viewer retries automatically and defaults to
`ws://127.0.0.1:8765/frames` on local HTTP, or `/frames` on the page's origin
when hosted. The collapsible **Frame debug** panel shows the relay endpoint,
the number of frames uploaded since the page loaded, and the latest frame
size. Use `?frames=ws://127.0.0.1:8766/frames` to select another endpoint,
such as an SSH-forwarded relay. If you change the viewer's HTTP port, pass
its origin to the relay with `--origin`, for example
`--origin http://127.0.0.1:8081`. Player State still needs its own feed at
`/player-state` on the viewer's origin.

## Browser-facing protocol

Both streams are server-to-browser WebSockets. For same-origin routes, the
browser uses `ws:` for HTTP and `wss:` for HTTPS. It does not send application
messages.

| Route           | Message                                                                                                                                             |
| --------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| `/frames`       | One complete WebP per binary message (up to 8 MiB and within the GPU's texture dimensions). Send frames at playback cadence.                        |
| `/player-state` | One complete JSON snapshot per text message. Send a snapshot on connect and repeat it at least once per second, even if the values haven't changed. |

```json
{ "hp": 82, "maxHp": 100, "stamina": 64, "maxStamina": 100, "playerLevel": 3 }
```

HP and Stamina are finite numbers between zero and their respective positive
maxima. Player Level is a positive integer. If the frame feed closes, the viewer
preserves the last frame, shows **NO FRAMES**, and reconnects. It allows up to
310 seconds without a frame for LingBot generation; the independent Player
State feed retries after five seconds of silence. Before the first valid
snapshot, the HUD shows placeholders.

The central relay unpacks LingBot batches into individual WebP messages. If the server switches to NVENC video (for example, H.264), that needs a video transport and matching decoder rather than the WebP message format. The browser can check the exact codec configuration with WebCodecs, then pass decoded frames to WebGPU for display. GPU upscaling and frame interpolation are outside this prototype.
