# CSC 4140 Final Project

## Demo hardware

The demo runs on an AWS EC2 `g7e.2xlarge` instance with one NVIDIA RTX PRO
6000 GPU, using the AWS Deep Learning AMI (DLAMI) for Ubuntu, release 26.06.

LingBot World, Qwen4 and Stable Audio all use GPU 0, including the
[journal caption setup](scripts/README.md#run-photo-analysis-on-ec2).
Run smoke tests one at a time. Check available GPU memory before starting
multiple models together.

## Start and stop the full demo

On a [prepared EC2 host](scripts/README.md#set-up-the-host-and-pull-model-weights)
with all three models downloaded, run this from the repository root on your laptop:

```sh
python3 scripts/demo.py
```

Wait for **Ready**, then open <http://127.0.0.1:8080/>. The command starts
Qwen4, LingBot, Stable Audio, the caption service, the AV1 relay with SFX,
the SSH forwards and the local viewer. Press **Ctrl-C** in the same terminal
to stop them all. The EC2 instance stays running.

See [demo options and logs](scripts/README.md#run-the-full-demo) for scene
selection, prerequisites and troubleshooting.

## Service ports

| Port    | Service                           | Endpoint or usage                                                                                                              |
| ------- | --------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| `30000` | LingBot World video generation    | WebSocket `/v1/realtime_video/generate`, started by [`server/lingbot/launch.sh`](server/lingbot/launch.sh).                    |
| `30001` | LingBot internal ZeroMQ broker    | SGLang automatically reserves the LingBot server port plus one. Keep this port free for LingBot.                               |
| `30002` | Stable Audio 3 Small SFX          | HTTP `POST http://127.0.0.1:30002/sfx`, started by [`server/sfx/launch.sh`](server/sfx/launch.sh).                             |
| `30003` | Qwen4 vision-language model (VLM) | HTTP `POST /v1/chat/completions`, started by [`server/vlm/launch.sh`](server/vlm/launch.sh) with thinking disabled by default. |
| `8765`  | LingBot frame relay               | Loopback WebSocket `/frames`; runs locally or on EC2.                                                                          |
| `8766`  | Optional journal captions         | Loopback HTTP `POST /captions` on EC2, forwarded over SSH.                                                                     |

## Prepare the model host

[`infra/prepare-env.yaml`](infra/prepare-env.yaml) sets up the SGLang
environment. [`infra/download-models.yaml`](infra/download-models.yaml) pulls
LingBot World, Qwen4, and Stable Audio from S3 by default.

On a new host, prepare the environment and pull all three models before
running [`infra/smoke-test.yaml`](infra/smoke-test.yaml). The smoke test starts
each service in turn; leave ports `30000`–`30003` free.

```bash
ansible-playbook -i path/to/inventory infra/prepare-env.yaml
ansible-playbook -i path/to/inventory infra/download-models.yaml
ansible-playbook -i path/to/inventory infra/smoke-test.yaml
```

On a prepared host, run just the download playbook. Use `--tags lingbot`,
`--tags vlm`, or `--tags sfx` to pull only that model. For example, to pull
Qwen4:

```bash
ansible-playbook -i path/to/inventory infra/download-models.yaml --tags vlm
```

Add `-e model_source=download` to download from Hugging Face instead of S3.

## Run a standalone smoke test

Run any of these on the model host after the weights are available. Each
command starts and stops only its own service. The smoke-test playbook calls
these same scripts.

```bash
bash server/lingbot/smoke-test.sh
bash server/vlm/smoke-test.sh
bash server/sfx/smoke-test.sh
```

LingBot saves a PNG frame under `/opt/dlami/nvme/work/smoke_frames/`, Qwen4
checks both bundled WebP fixtures, and Stable Audio saves a three-second WAV
to `/opt/dlami/nvme/work/sfx-test.wav`.

The SFX launcher installs the CUDA 12.8 PyTorch wheels in the Stable Audio
environment for the RTX PRO 6000 Blackwell GPUs.

## Test LingBot video generation

With the SGLang environment active, start LingBot:

```bash
bash server/lingbot/launch.sh
```

For FlashInfer kernel builds, the launcher checks for a compiler and headers
in `/opt/pytorch/cuda` (AWS PyTorch DLAMI), `/usr/local/cuda`, and
`/usr/local/cuda-13.2`, in that order. It prints the toolkit it selects.
If the DLAMI provides only a versioned CUDA runtime, the launcher creates a
`libcudart.so` link under `/opt/dlami/nvme/work/flashinfer-link/` and adds that
directory to the linker search path for both FlashInfer and SGLang JIT.
The CUDA version shown by `nvidia-smi` reports driver support, not the
installed compiler version.

In a second terminal, run the LingBot smoke test using the repository's uv
environment. It requests one chunk and saves its first RGB frame as a PNG under
`/opt/dlami/nvme/work/smoke_frames/`.

```bash
uv run server/lingbot/test-lingbot.py
```

Run `uv sync` from the repository root to set up the shared `.venv` for the
relay, dummy source, probe, and LingBot smoke-test client. The model services
use the environments set up by their existing launch instructions.

## Test the frame relay locally

Start the [browser viewer](client/README.md) and open
<http://127.0.0.1:8080>. It shows **DISCONNECTED** while the relay is down.
Click through Alice-01’s [photo survey briefing](client/README.md#photo-survey)
or press Enter. **F** saves a photograph and **J** opens the journal.
**P** freezes the exterior and mission clock while you explore the cabin.
After each save, the viewer automatically sends a resized copy to Qwen4 on
EC2 for a [caption](client/README.md#photo-analysis). The original stays local.
Approach the central seat and press **Enter** to take the [manual helm](client/README.md#manual-helm).
Save at least one photograph in each of three 30-second sectors. Two
hyperspace jumps connect them. In Sector 2, follow the supernova alarm
to the Equipment Room and deploy the shields. The journal shows your
result when the final sector ends or as soon as you fail an objective.
**Play Again** clears the journal and starts a new survey.
Press **G** to toggle the live FPS, LingBot generation time and WASD overlay.
Open **Frame debug → Input debug** at bottom right for input settings, or
use <http://127.0.0.1:8080/?debug> to expand both sections at startup.
Choose the World Source when starting the relay with `--mode time` or
`--mode lingbot`. Both use the same viewer and [AV1 protocol](client/README.md#browser-facing-protocol).
Update the relay, viewer, and probe together: `av1-v2` replaces the earlier
source-specific handshakes.
Use a browser with AV1 WebCodecs support, such as recent Chrome. With
`ffmpeg` and its `libaom-av1` encoder on `PATH`, start clock mode in a second
terminal:

```sh
uv run python -m server.relay --mode time
```

The viewer connects automatically and displays the relay's current UTC time
to milliseconds over a panning rainbow contour background. Clock mode sends
832×480 AV1 video at a target of 16 FPS and 600 Kbps, with no encoder
lookahead and a keyframe every second. Compare the displayed time with a
local UTC clock for a visual latency check. Clock skew between machines
affects that comparison. The clock relay needs no model or GPU.

With the viewer focused, tap **W**, **A**, **S**, or **D**. The relay draws the
five most recent presses, oldest first, into subsequent clock frames. This
also works through the SSH tunnel and lets you see the input round trip.

Open **Input debug → Relay text** to send a message over the same connection.
The clock relay echoes the text, adds it to the next generated clock frame,
and the viewer shows the round-trip time.

Open **Frame debug → Relay sound → Play sound** to hear the clock relay's
test signal over the same connection. It mixes independent stereo pink noise
with a short tick every second. FFmpeg needs the `libopus` encoder for this
test. The relay sends 48 kHz stereo Opus at a fixed 192 Kbps, and the viewer
reports the audio payload bitrate separately. This stresses a steady audio
bandwidth budget; the eventual game peak depends on its audio encoder settings.

### Generate sound effects in either relay mode

On the model host, start Stable Audio with `bash server/sfx/launch.sh`. Start the
relay on the same host with FFmpeg's `libaom-av1` and `libopus` encoders.
Choose one command. LingBot mode also requires the video model on port `30000`.

```sh
uv run python -m server.relay --mode lingbot --sfx-url http://127.0.0.1:30002/sfx
uv run python -m server.relay --mode time --sfx-url http://127.0.0.1:30002/sfx
```

Connect the viewer through the [same SSH tunnel](#run-the-same-relay-on-ec2).
In **Input debug → SFX model**, enter an **SFX prompt** such as “Heavy stone
door grinding open” and select **Generate sound**. The relay allows one
generation at a time. The three-second clip plays when ready. If clock test
audio is enabled, the viewer mutes it during the clip and restores it afterward.
With SFX enabled, the game prepares four clips after the first interaction:
hyperspace, supernova warning, shield deployment and impact. The browser
caches them in memory and plays them at the corresponding mission events.
Uncheck **Input debug → SFX model → Game sounds** to mute automatic playback.

Start Qwen4 on the relay host before connecting to generate sound prompts.
The relay sends Qwen4 only a built-in description of each effect, without
photos or journal data. If Qwen4 is unavailable or takes longer than three
seconds to respond, Stable Audio uses the built-in description directly.
Manual prompts go straight to Stable Audio. Without `--sfx-url`, the relay
omits both sound effects capabilities and the viewer hides the controls.

### Test LingBot mode with dummy frames

Stop clock mode first. Run these commands in separate terminals:

```sh
uv run python -m server.relay.dummy_source
```

```sh
uv run python -m server.relay --mode lingbot
```

The dummy source ignores the seed and sends a moving stripe in both inline
and split RGB24 batches. Add `--delay 7` to the dummy source to simulate
slow generation. Use the viewer or
`uv run python -m server.relay.probe --frames 32` to check the stream. LingBot
mode serves one frame client at a time, so close the viewer before using the
probe. If port `30000` is occupied, pass `--port 30010` to the dummy source
and `--ws-url ws://127.0.0.1:30010/v1/realtime_video/generate` to the relay.
The relay encodes raw RGB24 with the same FFmpeg AV1 settings as clock mode.

## Run the same relay on EC2

For the spaceship demo, use the [unified launcher](#start-and-stop-the-full-demo).
The [individual launch commands](scripts/README.md#run-lingbot-in-the-spaceship)
are also available for troubleshooting.
The viewer detects the relay mode automatically.

From a checkout under `/opt/dlami/nvme/work/` on EC2, run the relay in
`--mode time` for the clock test. For live generation, start LingBot on EC2
and run the relay in LingBot mode:

```sh
uv run python -m server.relay --mode lingbot
```

The LingBot relay and smoke test use the same starting scenes. Choose one
at startup with `--scene`. The survey cycles through the table below,
starting at that scene and wrapping back to Pelagos after Ember Rift.

| `--scene`           | Starting image and prompt                                                      |
| ------------------- | ------------------------------------------------------------------------------ |
| `pelagos` (default) | [Blue planet](server/lingbot/blue.webp) and distant stars, slow orbital motion |
| `lumen-shoal`       | [Luminous jellyfish](server/lingbot/bloom.webp) among purple nebulae           |
| `ember-rift`        | [Red emission nebulae](server/lingbot/red.webp) and interstellar dust          |

```sh
uv run python -m server.relay --mode lingbot --scene lumen-shoal
```

`--seed` and `--prompt` independently override the first visit's image
and description, including on mission restart. Later visits use the presets.
For example, to test the original forest image, pass
`--seed server/lingbot/forest-shrine.png --prompt "A quiet forest shrine in autumn"`.
The dummy source sends synthetic frames regardless of scene.

The relay listens on EC2 loopback. LingBot mode starts generation when a
client connects to `/frames`. Take the captain's seat with **Enter** and
hold **WASD** to control subsequent generation chunks. Release the keys for
neutral input. Leaving the seat restores the scripted camera sequence.
The viewer sends uppercase WASD to the relay. At the helm, W/S move forward
and backward (`w`/`s`), while A/D turn the camera left and right (`j`/`l`).
Scripted flight keeps its sideways motion (`a`/`d`). LingBot's
[camera transform](https://github.com/sgl-project/sglang/blob/18d1810b87b183902d357d70e200fa4756aca8c8/python/sglang/multimodal_gen/configs/pipeline_configs/lingbot_world.py#L153-L160)
is case-sensitive. To check live steering, hold **A** for several chunks,
release, then hold **D**. Once buffered frames play out, scenery should
move right, settle, then move left.

During hyperspace the relay opens a fresh LingBot session using the next
seed and prompt. The same WebSocket and AV1 encoder serve both windows
throughout the flight. The tunnel keeps moving and covers both windows
until the new scene starts streaming.
Pass `--chunks 4` to limit each connection to four chunks. Keep the relay and
LingBot together on the model host: 16 raw 832×480 RGB frames occupy about
18.3 MiB. The relay sends compressed AV1 video to the viewer.

On your laptop, start the viewer and forward local port `8765` to the EC2 relay:

```sh
bash scripts/ec2-client.sh
```

Open <http://127.0.0.1:8080/> to use the tunnel.
Alternatively, run the probe from the repository root:

```sh
uv run python -m server.relay.probe --frames 16
```

The probe reports elapsed time from before the WebSocket connection to each
received frame, not one-way network latency.

## Test Qwen4 frame analysis

After preparing the models, start the VLM. On first launch, it installs a
pinned [Qwen4-compatible SGLang build](https://github.com/sgl-project/sglang/pull/55182)
into `/opt/dlami/nvme/work/qwen4-venv`, separate from the LingBot environment.
Like LingBot, the launcher uses the host CUDA Toolkit for kernel builds when
it finds one. If the toolkit lacks `libcudart.so`, the launcher adds a linker
alias pointing to Qwen4's CUDA runtime.

To share GPU 0 with LingBot and SFX, the launcher limits Qwen4 to one
request at a time, a 4,096-token context, 8,192 total cache tokens and
eight Mamba cache slots. It disables prefill CUDA graphs and captures decode
graphs for batch size one. The FP8 model stays unchanged. In the EC2 caption
test, Qwen4 used about 40 GiB with these settings.

```bash
bash server/vlm/launch.sh
```

Test Qwen4 directly with the two synthetic WebP fixtures. The clear passage
is expected to return `hazard: false`; the lava-blocked passage is expected
to return `hazard: true`. The smoke test validates the response format and
prints the result for comparison.

```bash
bash server/vlm/test-vlm.sh --frame server/vlm/fixtures/clear-stone-passage.webp
bash server/vlm/test-vlm.sh --frame server/vlm/fixtures/lava-blocked-passage.webp
```

To analyze a generated PNG with the VLM smoke test, convert it to WebP first.
