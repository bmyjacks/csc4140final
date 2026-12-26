# LingBot World Viewer

To run the viewer locally, run this from the repository root:

```sh
uv run python -m http.server 8080 --bind 127.0.0.1 --directory client/src/client/web
```

Open <http://127.0.0.1:8080> in a WebGPU-capable browser. The viewer shows
**DISCONNECTED** while the [central relay](../README.md#test-the-frame-relay-locally)
is offline. The viewer retries automatically and defaults to
`ws://127.0.0.1:8765/frames` on local HTTP, or `/frames` on the page's origin
when hosted. Use `?frames=ws://127.0.0.1:8767/frames` to select another endpoint,
such as the SFX test relay. If you change the viewer's HTTP port, pass
its origin to the relay with `--origin`, for example
`--origin http://127.0.0.1:8081`.

## Photo survey

Click Alice-01’s panel or the scene, or press **Enter**, to advance the five
transmissions. **Begin survey** lets you walk around the ship. The HUD shows
your current compartment, the exterior feed status, the sector and its
photo objective. Press **H** to hide or show the HUD. The pause, photo and
journal buttons and debug panels remain accessible.

Alice-01 is silent by default. Press **V** to hear the current Ship Comms
caption once using browser speech synthesis. Advancing or dismissing a line
stops its voice. For automatic narration, enable **Input debug → Auto-read
Alice-01 captions**. This setting is independent of game sounds. HUD values,
alerts, journal entries and photo captions are never sent to speech synthesis.

After the briefing, face Alice-01 on the bridge within 3.35 m, including
vertical distance. Press **Enter**, click her prompt or click the robot
for a short reminder. With the mouse locked, aim at her with the center of
the view. You can keep walking. Timed announcements take priority. Alice
tracks your position and gestures during transmissions. The survey clock
pauses while a transmission is open. The system’s
reduced-motion setting keeps her gaze while suppressing idle motion,
blinking, speaking gestures and light pulses.

Each sector lasts 30 active seconds. Visit Pelagos, Lumen Shoal and Ember Rift
once each, with two jumps between them. LingBot starts at the relay's selected scene and generates
a new exterior for each visit. Time mode keeps the clock behind the glass
while the survey advances locally. The countdown runs while
the tab is visible and the feed is **STREAMING**, including while you read
the journal. **PENDING** and **DISCONNECTED** put it on hold.

Save at least one photo per sector. A sector ending without one immediately
ends the survey with **Mission Failed — Not Enough Photos**. The deadline
waits for photos already saving, including ones taken in the last second.
Qwen4 captions are optional. In Sector 3, **Mission ends in** counts down
to the result. Even with three qualifying photos, you have the full final
sector to take more.

### Exterior Pause

Press **P** or click **Pause** during exploration, at the helm or mid-jump.
Both windows, their lighting, the jump and the mission clocks hold. You
can still walk around the cabin and read the journal. The shutter and
steering are disabled. Close the journal to resume. The supernova
emergency, briefing and mission report do not allow manual pause.

Press **P** again or click **Resume** to return to the next live frame.
Video decoding continues without replaying missed frames. Relay audio,
effects and text stay live. The HUD timer shows **PAUSED** independently
of the connection status. While paused, Frame debug can show **STREAMING**
with zero displayed FPS and a rising frame age.

### Manual helm

Walk within 1.65 m of the central pilot seat. Press **Enter**, click the
seat or use **Take the helm**. Use **WASD** to steer.
The flight stick and indicator show your keyboard input.
**F** records a Helm view. Press **Enter** or click **Leave helm** to return
to your previous position and orientation at rest.

With **CAMERA INPUT** shown, hold W/S to move forward/backward or A/D to
turn left/right. Turning left moves scenery to the right. LingBot samples
held keys at generation boundaries, so previously
generated frames play before a turn appears. Releasing all keys sends neutral
input. Leaving the seat restores scripted movement. **LOCAL INPUT** means the
relay has no steering support. The viewer emits `helm-input` events on `window` with
`detail` fields `active`, `x` (right), `y` (forward), `magnitude` (0–1) and
`actions` (an array of WASD letters). The stick centers on key release, on
loss of focus, and when the journal opens. The Time relay can still echo
physical key presses for diagnostics.

### Hyperspace and supernova

The first two successful visits end with a 3.4-second jump across both windows. The
shutter and steering pause during transit. Arrival reports the previous
sector's photo result and starts a fresh 30 seconds. The jump can last
longer while the destination loads. The tunnel keeps moving during loading,
but the destination countdown waits for arrival. Reduced motion replaces
the moving tunnel with a stationary haze and suppresses bright flashes.

After 15 active seconds in Sector 2, a supernova interrupts the
survey once. The alarm releases the helm, closes the journal and appears
even with the HUD hidden. You have **20 seconds** to reach the Equipment
Room. From the bridge, go through the aft hatch and follow the passage to
the junction. Follow the on-screen directions to the central column.
Face its orange display within 2.25 m and press **Enter**, click the display
or use **Deploy shields**.

The bridge camera shows the shield absorbing the impact. **Esc**, **WASD**
or **Return to console** restores your view in the Equipment Room. The
sector countdown resumes after recovery. Missing the deadline ends the
survey with **Mission Failed — Supernova Impact**. Hidden tabs and feed
holds pause the mission and emergency clocks.

The final Exploration Journal shows the result, each sector’s photo count,
and all saved photos. You can enlarge or download photos and review captions.
**Play Again** clears the journal and returns to Alice’s briefing on the live connection.

For a quick check after the briefing, use [jump preview](http://127.0.0.1:8080/?jump=preview)
to start at the helm with eight seconds to take a photo before the first jump, or
[storm preview](http://127.0.0.1:8080/?storm=preview) for an alarm after four
seconds. Restarting after failure restores normal timings.

### Exploration Journal

Face the bridge window or frame the center of the lounge porthole while
the feed is live. Press **F** or click **Take photo**. The full-resolution
WebP includes the cabin and exterior. All overlays are excluded. Up to four
shots can be saving at once. A photo counts toward its original sector
only once the browser finishes saving it.

Press **J** to open or close the latest journal spread. Use the arrow keys
or **Previous** and **Next** to turn pages. Click a photograph to enlarge
it, then **Save image** to download it. **Esc** closes the enlarged view
or the journal. Click the scene again to resume mouse control.

Original photos and metadata stay in this browser’s IndexedDB (`alice.exploration`,
store `photos`). Opening or reloading the flight viewer clears photos and
captions for that browser origin, including other tabs on the same port.
Use **Save image** before reloading or choosing **Play Again** to keep a
copy. Relay reconnects keep the journal.
Opening a saved photo does not trigger another analysis.

### Photo Analysis

After each successful save, the viewer automatically sends a resized JPEG
(up to 960 pixels on the long edge) through the SSH forward to the
[EC2 caption service](../scripts/README.md#run-photo-analysis-on-ec2).
Photos are analyzed in order, even with the journal closed. Older photos
can still be submitted with **Analyze with Qwen4**. The service processes
each image in memory and asks Qwen4 to describe the visible exterior in
one English sentence.
The request excludes the sector name and journal metadata.

The journal saves the caption with the original entry. During the same
flight and sector, the caption can also appear briefly on the HUD after
you close the journal and Alice finishes speaking. Analysis does not affect
sector credit. **Retry** or **Analyze again** sends a new copy. A failed
request leaves any previous caption intact. The caption service accepts
the viewer on `http://127.0.0.1:8080` or `http://localhost:8080`.

The survey UI, journal, helm, jumps and emergency are adapted from `redesign/spaceship-exploration`
(`152ea3b`). Share Tech Mono Latin comes from `@fontsource/share-tech-mono`
5.3.1 under the [SIL Open Font License](src/client/web/cockpit/fonts/OFL.txt).

## Spaceship windows

Start [LingBot on EC2](../scripts/README.md#run-lingbot-in-the-spaceship)
or [test with dummy frames](../README.md#test-lingbot-mode-with-dummy-frames).
Select the World Source at relay startup with `--mode lingbot` or `--mode time`.
**Frame debug → World source** displays the name the relay sends. Both
sources use the same glass projection. In LingBot mode,
**Input debug → Relay input** reads **Helm ready**. You can explore during
startup and between batches; the glass holds the last available frame.
Walking in the cabin never steers the exterior camera.

The bridge and lounge reflect the exterior color on cabin surfaces.
Both window reflections and nearby lights use the same video. The viewer
samples the center of the source up to eight times a second and smooths
the color in linear light. The lighting holds between frames. Glass tint,
the edge fade and HUD graphics stay out of the
measurement. Jump and emergency lighting take priority.

The viewer loads Three.js 0.183.2 from jsDelivr, so the first load needs
internet access. No npm install or build step is required. Use `three/webgpu`
for Three.js classes and `three/tsl` for shaders. Keep all import map entries
on the same release. The scoped mapping resolves `GLTFLoader`'s internal
`three` imports to the same WebGPU module as the viewer.

### Free exploration

After the briefing, click the scene to capture
the mouse. In browsers that deny pointer lock, click to focus and drag with
the left mouse button to look around. Press Escape to release the controls.

| Control      | Action                                                |
| ------------ | ----------------------------------------------------- |
| W / S, A / D | Walk forward / backward, left / right                 |
| Mouse        | Look around with a level horizon                      |
| R            | Level the camera while keeping its horizontal heading |
| Home         | Return to the starting bridge pose at rest            |

Walk at 3.2 m/s, including diagonally. Turning changes your heading.
Looking up or down keeps your eyes at 1.81 m and your feet on the deck.
Release the movement keys, press Escape or open the journal to stop immediately.

**Input debug** shows speed and velocity in ship coordinates, in m/s.
Positive X points toward the ship’s right side, positive Y points up
and negative Z points toward the window.

Start behind the pilot seat. On narrow screens, the initial view and
**Home** turn slightly toward Alice-01. Turn around to find the automatic bridge
hatch, then follow the corridor to the facing lounge and equipment room
hatches. Turn left into the crew lounge to see the round porthole above
the sofa. Walk around the coffee table to get closer. Your 0.32 m radius
allows you to slide along walls and furniture while moving diagonally.
Small details and decorations have no individual colliders.

For fixed-camera checks, use the [pilot seat](http://127.0.0.1:8080/?view=pilot)
or [bridge](http://127.0.0.1:8080/?view=bridge). Both fit a centered crop of
the source to the window and skip walking controls and the photo survey.

### Time-mode test

For a local test, start the viewer above and run this in a second terminal
with FFmpeg on `PATH`:

```sh
uv run python -m server.relay --mode time
```

Finish the briefing. Look for **STREAMING** and a moving clock. Press **F**
on the bridge, then walk into the lounge and face
the porthole above the sofa. The clock should still be advancing
and readable left to right. Press WASD and compare the keys in the window
with **Input debug**. Take a lounge photo and check both entries with **J**.
Stop the relay and check that you can still walk with the last image in the
window while the countdown pauses. Restart the relay to resume playback.

### Exterior projection

In free exploration both windows share one continuously updated video texture
in LingBot and Time modes. Each ray from the eye through the glass selects
a direction relative to that window. The bridge looks forward (−Z), tilted
10° up to clear the helm. The lounge looks level toward +X, with +Z to the
right. The same landmark can appear ahead in both rooms. The automatic
hatches keep the two views separate as you walk.

The camera has a 54° vertical field of view. Each window assumes 90° of
horizontal source coverage. The image fades to black over the outer 10% of
each edge and stays black beyond it. The stream has no depth, so the exterior
is treated as distant.
Cabin movement never changes LingBot's location.

The viewer uses WebGPU bicubic filtering when enlarging the video.
Add `?upscale=bilinear` (or `&upscale=bilinear` alongside `frames`) to
compare it with the original filter. Frame size in **Frame debug** is the
source resolution.

### Spaceship model

The viewer loads `client/art/spaceship.glb` from `redesign/spaceship-exploration` (`152ea3b`)
via a relative symlink in `client/src/client/web`. If deploying only the web
directory, copy the target file to `spaceship.glb` in the deployment output.
The GLB is about 51 MB and includes its textures.

Keep the model at unit scale, with the glass nodes (`WindowGlass` and
`LoungeGlass`) separate from `WindowFrame` and `LoungeWindowFrame`. The
viewer replaces the glass materials and draws the bridge image behind the
two wings so they occlude it at oblique angles. The pilot and bridge presets
still fit the crop to the original bridge opening. See the
[texture credits](src/client/web/cockpit/maps/SOURCES.md) for asset sources.

## Live performance and diagnostics

Press **G** to toggle the top-right overlay. **FPS** counts newly drawn
video frames per second. **Generation** shows the latest LingBot chunk's
generation time in milliseconds, excluding playback pacing, video delivery
and browser rendering. The relay forwards SGLang's `scheduler_forward_ms`
as `{"type":"chunk-stats","generationMs":823}`. A dash means no measurement
is available, including in Time mode. WASD lights up while keys are held.

LingBot playback starts at 12 FPS. The relay adjusts between 8 and 16 FPS
using the time from each steering event to the last RGB batch of the next
chunk. It gradually builds up to six spare frames (about 450 ms at 13 FPS)
to cover brief delays. This can add steering latency. A longer interruption
or sustained delivery below 8 FPS can still cause pauses. Time mode stays
at 16 FPS.

Open **Frame debug** at bottom right for details, including the nested
**Input debug** controls. Open [the debug view](http://127.0.0.1:8080/?debug)
to expand both sections at startup.

The **Frame debug** panel shows the relay endpoint and latest frame dimensions,
plus:

- **Local UTC:** The browser's clock, displayed to milliseconds. Compare it
  with the relay's time-mode frames using synchronized clocks.
- **Render FPS:** Newly drawn relay frames per second. Cabin movement runs
  on the browser animation loop independently of this count.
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

### Frame feed

Both modes send ordered AV1 chunks on `/frames`. Time can interleave test
audio packets and SFX clips. Binary messages can be up to 8 MiB.

Update the viewer, relay, and probe together. The `av1-v2` protocol replaces
the source-specific handshakes and feature query parameters. The first
message on `/frames` is one JSON text message, sent before video or optional
channels start. Example:

```json
{
  "type": "av1-v2",
  "source": "Time",
  "features": ["keys", "text", "audio"],
  "firstFrameTimeoutMs": 5000,
  "frameTimeoutMs": 5000
}
```

`source` is a nonempty display name. The viewer enables only the features
listed in `features` that it understands. A video-only source sends `[]`.
Timeouts are positive integer milliseconds, up to 2,147,483,647. Time uses
5 seconds for both. LingBot allows 10 minutes for its first frame and
60 seconds between frames thereafter.

**PENDING** means the viewer is waiting for the first frame or the relay
sent `{"type":"pending"}` during a gap. LingBot sends this message after
a one-second batch gap. It does not extend the video timeout. Playback
returns to **STREAMING** on the next decoded frame. On timeout or connection
loss the viewer shows **DISCONNECTED** and retries immediately, then backs
off on repeated failures. Both windows retain the last frame while waiting.

Video uses 8-bit AV1 Main profile (`av01.0.04M.08`) at 832×480. Each video
packet starts with a one-byte keyframe flag (1 for key, 0 for delta) and an
unsigned 64-bit little-endian presentation timestamp in microseconds, followed
by one AV1 temporal unit. The viewer decodes chunks in order with WebCodecs
and draws them with WebGPU. On decode errors or excessive backlog it reconnects
and starts from the new connection's first keyframe.

### Optional channels

With `navigation` enabled, `firstSector` in the header identifies the
starting preset. The helm sends `{"type":"helm","active":true,"actions":["W","D"]}`
on input changes. An empty list is neutral; `active:false` restores autopilot.
The viewer sends `{"type":"sector","number":2}` once the jump covers both
windows and resends the current visit on reconnect. The relay chooses the
corresponding preset and sends `{"type":"sector-loading"}` before the new
frames. This renews the first-frame timeout without resetting the AV1 decoder.

With `keys` enabled, the viewer sends a text message such as
`{"type":"key","key":"W"}` for each WASD key press, ignoring auto-repeat.
Time mode draws the last five presses for that connection into the streamed
frames.
The **Input debug** section shows the last five presses detected by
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

With `text` enabled, the client can send
`{"type":"text","id":1,"text":"Hello"}` as a WebSocket text message. The ID is
a positive JavaScript-safe integer; the message must contain non-blank text
up to 1,000 UTF-8 bytes. The relay returns either
`{"type":"text-echo","id":1,"text":"Hello"}` or a `text-error` object with the
same ID and a `message` explaining a validation failure. LingBot mode does
not announce the text channel.

Time advertises `audio` when FFmpeg supports `libopus`. The browser starts
a stream with
`{"type":"audio","id":1,"enabled":true}` and stops it with
`{"type":"audio","enabled":false}`. The stream ID is a nonzero unsigned
32-bit integer chosen by the browser. Each audio binary message starts with
tag byte `2`, the stream ID and the zero-based packet index as unsigned
32-bit little-endian integers, then a raw Opus packet (48 kHz stereo, 20 ms).
The tag distinguishes audio from AV1 key (`1`) and delta (`0`) chunks.
Encoder failures return `{"type":"audio-error","id":1}` without stopping
video. Audio starts only after a browser playback gesture.

With [SFX enabled on either relay](../README.md#generate-sound-effects-in-either-relay-mode),
**Input debug → SFX model** shows a separate prompt field. **Generate sound**
submits the prompt and enables playback. The viewer plays the complete clip
when ready and mutes the noise and ticking only while the clip plays. The
prompt stays in the field for a manual retry; requests are never replayed
automatically after a disconnect.

With `game-sfx` advertised, the game requests `jump`, `warning`, `impact`
and `shield` one at a time, e.g. `{"type":"sfx","id":4294967295,"event":"jump"}`.
The viewer requests a fresh impact clip for each mission and caches the other
clips for the page session. If the impact clip is unavailable when the wave
hits, the browser synthesizes a backup boom. Other missing cues are skipped.
The backup also works without an SFX relay after a click or keypress in the game.
To mute game sounds or retry missing clips, toggle **Game sounds** under
**Frame debug → Input debug**.

With `sfx` enabled, the browser sends
`{"type":"sfx","id":1,"prompt":"Heavy stone door grinding open"}`. The ID must
be a nonzero unsigned 32-bit integer and the prompt must contain non-blank
text of at most 1,000 Unicode code points. A success is one binary message:
tag byte `3`, the request ID as a little-endian unsigned 32-bit integer,
then the complete Ogg Opus clip (up to 128 KiB). Invalid, busy, and failed
requests return a `sfx-error` JSON object with the request `id` and a `message`.
