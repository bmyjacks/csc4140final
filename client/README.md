# LingBot World Viewer

To run the viewer locally, run this from the repository root:

```sh
uv run python -m http.server 8080 --bind 127.0.0.1 --directory client/src/client/web
```

Open <http://127.0.0.1:8080> in a WebGPU-capable browser. The viewer shows
**NO FRAMES** until the [central relay](../README.md#test-the-frame-relay-locally)
delivers a frame. The viewer retries automatically and defaults to
`ws://127.0.0.1:8765/frames` on local HTTP, or `/frames` on the page's origin
when hosted. Use `?frames=ws://127.0.0.1:8767/frames` to select another endpoint,
such as the SFX test relay. If you change the viewer's HTTP port, pass
its origin to the relay with `--origin`, for example
`--origin http://127.0.0.1:8081`. Player State still needs its own feed at
`/player-state` on the viewer's origin.

## Spaceship window

The viewer loads Three.js 0.183.2 from jsDelivr, so the first load needs
internet access. No npm install or build step is required. Use `three/webgpu`
for Three.js classes and `three/tsl` for shaders. Keep all import map entries
on the same release. The scoped mapping resolves `GLTFLoader`'s internal
`three` imports to the same WebGPU module as the viewer.

The [pilot view](http://127.0.0.1:8080/) looks out from the center seat.
Use the [bridge view](http://127.0.0.1:8080/?view=bridge) to see the full
cockpit and ARC-07 from the model's original viewpoint. Both cameras are fixed.

For a local test, start the viewer above and run this in a second terminal
with FFmpeg on `PATH`:

```sh
uv run python -m server.relay --mode time
```

Look for **LIVE FRAMES**, a moving clock and a stationary cabin. Press WASD
and compare the keys in the window with **Input debug**. Collapse the debug
panels for an unobstructed view. **HUD OFFLINE** is expected without a
Player State feed. Stop the relay to check that the last image stays in the
window, then restart it to resume playback.

Time mode and LingBot supply the same exterior plane. The viewer fits the
video to the opening with a centered crop, preserving the source aspect
ratio. A separate glass mesh adds a slight tint, brighter edges and a
simulated reflection. The camera stays fixed relative to the cabin.

The viewer uses WebGPU bicubic filtering when enlarging the video.
Add `?upscale=bilinear` (or `&upscale=bilinear` alongside `frames`) to
compare it with the original filter. Frame size in **Frame debug** is the
source resolution.

### Spaceship model

The viewer loads `client/art/spaceship.glb` from `redesign/spaceship-exploration`
via a relative symlink in `client/src/client/web`. If deploying only the web
directory, copy the target file to `spaceship.glb` in the deployment output.
The GLB is about 51 MB and includes its textures.

Keep the model at unit scale, with `WindowGlass` and `WindowFrame` separate.
The viewer replaces only the glass material and projects the glass outline
onto the exterior video plane. The surrounding frame and instruments occlude
the video. See the [model handoff](art/HANDOFF.md) for coordinates and the
[texture credits](src/client/web/cockpit/maps/SOURCES.md) for asset sources.

## Debug panels

The **Frame debug** panel shows the relay endpoint and latest frame dimensions,
plus:

- **Local UTC:** The browser's clock, displayed to milliseconds. Compare it
  with the relay's time-mode frames using synchronized clocks.
- **Render FPS:** Newly drawn relay frames per second.
- **Incoming bitrate:** Video frame payload throughput, excluding transport overhead.
- **Relay sound:** Clock test playback controls and the test signal's payload
  bitrate. Select **Play sound** to start the noise and ticking.
- **Receive to draw:** Time from receiving the last drawn frame in the browser
  to submitting its draw to WebGPU. It excludes network transit.
- **Last frame age:** Time since the last new frame was drawn. It keeps
  increasing while playback is stalled or disconnected.

## Browser-facing protocol

For same-origin WebSocket routes, the browser uses `ws:` for HTTP and `wss:`
for HTTPS.

| Route           | Message                                                                                                                                             |
| --------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| `/frames`       | Both modes send ordered AV1 chunks. Clock mode can interleave test audio packets and SFX clips. Binary messages can be up to 8 MiB.                 |
| `/player-state` | One complete JSON snapshot per text message. Send a snapshot on connect and repeat it at least once per second, even if the values haven't changed. |

For the keyboard round-trip test, the viewer adds `clock-input=1` to the
frame WebSocket query. Only time mode replies with the text message
`clock-input-v1`. After that reply, the viewer sends a text message such as
`{"type":"key","key":"W"}` for each WASD key press, ignoring auto-repeat.
Time mode draws the last five presses for that connection into the streamed
frames.
The separate **Input debug** panel shows the last five presses detected by
the browser, even with no relay, and whether the relay accepts key input.
Compare it with the list drawn into the clock frames. The browser history
survives a reconnection; the relay starts a fresh history for each connection.

To test text delivery, open **Input debug → Relay text**, enter a message, and
select **Send**. Time mode returns the text and the viewer reports the round
trip. The next generated clock frame shows the latest accepted message for
that connection. The video shows up to three lines with an ellipsis for
longer messages; the full echo stays in Input debug. Typing in the message
box does not send WASD input. A disconnect or missing echo leaves the draft
in place for a manual retry.

The viewer adds `clock-text=1` to the same `/frames` WebSocket query. Time mode
announces the channel with `clock-text-v1`. The client can then send
`{"type":"text","id":1,"text":"Hello"}` as a WebSocket text message. The ID is
a positive JavaScript-safe integer; the message must contain non-blank text
up to 1,000 UTF-8 bytes. The relay returns either
`{"type":"text-echo","id":1,"text":"Hello"}` or a `text-error` object with the
same ID and a `message` explaining a validation failure. LingBot mode does
not announce the text channel.

```json
{ "hp": 82, "maxHp": 100, "stamina": 64, "maxStamina": 100, "playerLevel": 3 }
```

HP and Stamina are finite numbers between zero and their respective positive
maxima. Player Level is a positive integer. If the frame feed closes, the viewer
preserves the last frame and reconnects. The independent Player State feed
retries after five seconds of silence. Before the first valid
snapshot, the HUD shows placeholders.

LingBot announces `lingbot-av1-v1` immediately. **Frame debug** shows
**PENDING** while waiting up to 10 minutes for the first frame, including
cold-start JIT compilation. During playback the viewer shows **STREAMING**
and holds the last frame across batch gaps. If a gap lasts more than one
second, the relay sends `lingbot-batch-end` and the viewer shows **PENDING**.
After playback starts, the timeout is 60 seconds without video. On timeout
or connection loss, the viewer shows **DISCONNECTED** and retries immediately. Repeated
failures use a retry delay.

Clock mode announces `clock-av1-v1`. Both modes use 8-bit AV1 Main profile
(`av01.0.04M.08`) at 832×480. Each binary message starts with a one-byte
keyframe flag (1 for key, 0 for delta) and an unsigned 64-bit little-endian
presentation timestamp in microseconds, followed by one AV1 temporal unit.
The viewer decodes chunks in order with WebCodecs and draws them with WebGPU.
On decode errors or excessive decode backlog, it reconnects and starts from
the new connection's first keyframe.

For audio, the viewer adds `clock-audio=1` to the `/frames` query. Clock mode
announces `clock-audio-v1`. The browser starts a stream with
`{"type":"audio","id":1,"enabled":true}` and stops it with
`{"type":"audio","enabled":false}`. The stream ID is a nonzero unsigned
32-bit integer chosen by the browser. Each audio binary message starts with
tag byte `2`, the stream ID and the zero-based packet index as unsigned
32-bit little-endian integers, then a raw Opus packet (48 kHz stereo, 20 ms).
The tag distinguishes audio from AV1 key (`1`) and delta (`0`) chunks.
Encoder failures return `{"type":"audio-error","id":1}` without stopping
video. Audio starts only after a browser playback gesture.

With [SFX enabled on the clock relay](../README.md#generate-sound-effects-in-time-mode),
**Input debug → SFX model** shows a separate prompt field. **Generate sound**
submits the prompt and enables playback. The viewer plays the complete clip
when ready and mutes the noise and ticking only while the clip plays. The
prompt stays in the field for a manual retry; requests are never replayed
automatically after a disconnect.

The viewer adds `sfx=1` to the `/frames` query; a configured clock relay
announces `sfx-v1`. The browser sends
`{"type":"sfx","id":1,"prompt":"Heavy stone door grinding open"}`. The ID must
be a nonzero unsigned 32-bit integer and the prompt must contain non-blank
text of at most 1,000 Unicode code points. A success is one binary message:
tag byte `3`, the request ID as a little-endian unsigned 32-bit integer,
then the complete Ogg Opus clip (up to 128 KiB). Invalid, busy, and failed
requests return a `sfx-error` JSON object with the request `id` and a `message`.
