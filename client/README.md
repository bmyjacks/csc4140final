# LingBot World Viewer

To preview the viewer page locally, run this from the repository root:

```sh
python3 -m http.server 8080 --bind 127.0.0.1 --directory client/src/client/web
```

Open <http://127.0.0.1:8080> in a WebGPU-capable browser. This static preview has no frame or Player State feeds. To display live frames, serve the page and proxy `/frames` to the [central relay](../README.md#test-the-frame-relay-locally) on the same origin. `/player-state` needs a separate feed on that origin.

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

The central relay unpacks LingBot batches into individual WebP messages. If the server switches to NVENC video (for example, H.264), that needs a video transport and matching decoder rather than the WebP message format. The browser can check the exact codec configuration with WebCodecs, then pass decoded frames to WebGPU for display. GPU upscaling and frame interpolation are outside this prototype.
