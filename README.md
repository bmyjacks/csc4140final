# CSC 4140 Final Project

## Demo hardware

The demo runs on an AWS EC2 `g7e.24xlarge` instance with four NVIDIA RTX PRO
6000 GPUs, using the AWS Deep Learning AMI (DLAMI) for Ubuntu, release 26.06.

For initial testing, the LingBot World, Qwen4, and Stable Audio launchers
all use GPU 0. Run their smoke tests one at a time.

## Service ports

| Port    | Service                            | Endpoint or usage                                                                                                              |
| ------- | ---------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| `30000` | LingBot World video generation     | WebSocket `/v1/realtime_video/generate`, started by [`server/lingbot/launch.sh`](server/lingbot/launch.sh).                    |
| `30001` | Qwen4 vision-language model (VLM)  | HTTP `POST /v1/chat/completions`, started by [`server/vlm/launch.sh`](server/vlm/launch.sh) with thinking disabled by default. |
| `30002` | Stable Audio 3 Small SFX           | HTTP `POST http://127.0.0.1:30002/sfx`, started by [`server/sfx/launch.sh`](server/sfx/launch.sh).                             |
| `8765`  | LingBot frame relay                | Loopback WebSocket `/frames`; runs locally or on EC2.                                                                         |

## Prepare the model host

[`infra/prepare-models.yaml`](infra/prepare-models.yaml) sets up the SGLang
environment and pulls the LingBot, Qwen4, and Stable Audio models from S3.

Run [`infra/smoke-test.yaml`](infra/smoke-test.yaml) separately after preparing
the host. It starts and tests each service in turn; leave ports `30000`–`30002`
free.

```bash
ansible-playbook -i path/to/inventory infra/prepare-models.yaml
ansible-playbook -i path/to/inventory infra/smoke-test.yaml
```

## Run a standalone smoke test

Run any of these on the model host after the weights are available. Each
command starts and stops only its own service. The smoke-test playbook calls
these same scripts.

```bash
./server/lingbot/smoke-test.sh
./server/vlm/smoke-test.sh
./server/sfx/smoke-test.sh
```

LingBot saves a WebP frame under `/opt/dlami/nvme/work/smoke_frames/`, Qwen4
checks both bundled WebP fixtures, and Stable Audio saves a three-second WAV
to `/opt/dlami/nvme/work/sfx-test.wav`.

The SFX launcher installs the CUDA 12.8 PyTorch wheels in the Stable Audio
environment for the RTX PRO 6000 Blackwell GPUs.

## Test LingBot video generation

With the SGLang environment active, start LingBot:

```bash
./server/lingbot/launch.sh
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
environment. It requests one chunk and saves its first WebP frame under
`/opt/dlami/nvme/work/smoke_frames/`.

```bash
uv run server/lingbot/test-lingbot.py
```

Run `uv sync` from the repository root to set up the shared `.venv` for the
relay, dummy source, probe, and LingBot smoke-test client. The model services
use the environments set up by their existing launch instructions.

## Test the frame relay locally

Run these commands from the repository root in three terminals. The dummy source
cycles through two WebP fixtures and exercises both batch formats that the relay
accepts from LingBot. This test needs no model weights or GPU.

```sh
uv run python -m server.relay.dummy_source
```

```sh
uv run python -m server.relay --seed server/vlm/fixtures/clear-stone-passage.webp
```

```sh
uv run python -m server.relay.probe --frames 16
```

The probe should print 16 binary WebP messages. The dummy source uses port
`30000` by default; if it is occupied, pass `--port 30010` to the dummy source
and `--ws-url ws://127.0.0.1:30010/v1/realtime_video/generate` to the relay.

## Run the same relay on EC2

To measure the network path over SSH, run the same dummy source and relay
commands from a checkout under `/opt/dlami/nvme/work/` on EC2. To include live
generation instead, start LingBot in place of the dummy source and run the
relay with its default model seed:

```sh
uv run python -m server.relay
```

The relay listens on EC2 loopback and starts generation when a client connects
to `/frames`. It sends one binary WebP per message at up to 16 fps and closes
after one chunk by default. Pass `--chunks 4` to test scripted camera motion
across chunks. Only one frame client can generate at a time.

On your laptop, forward an unused port to the EC2 relay:

```sh
ssh -N -L 127.0.0.1:8766:127.0.0.1:8765 <user>@<ec2-host>
```

In another laptop terminal, from the repository root, run the probe:

```sh
uv run python -m server.relay.probe --url ws://127.0.0.1:8766/frames --frames 16
```

The probe reports elapsed time from before the WebSocket connection to each
received frame. Compare the dummy-source runs locally and through the tunnel
with the same frame count; the readings are client-observed arrival times,
not one-way network latency. The browser viewer is separate from this test.

## Test Qwen4 frame analysis

After preparing the models, start the VLM. On first launch, it installs a
pinned [Qwen4-compatible SGLang build](https://github.com/sgl-project/sglang/pull/55182)
into `/opt/dlami/nvme/work/qwen4-venv`, separate from the LingBot environment.
Like LingBot, the launcher uses the host CUDA Toolkit for kernel builds when
it finds one. If the toolkit lacks `libcudart.so`, the launcher adds a linker
alias pointing to Qwen4's CUDA runtime.

```bash
./server/vlm/launch.sh
```

Test Qwen4 directly with the two synthetic WebP fixtures. The clear passage
is expected to return `hazard: false`; the lava-blocked passage is expected
to return `hazard: true`. The smoke test validates the response format and
prints the result for comparison.

```bash
./server/vlm/test-vlm.sh --frame server/vlm/fixtures/clear-stone-passage.webp
./server/vlm/test-vlm.sh --frame server/vlm/fixtures/lava-blocked-passage.webp
```

To analyze a generated frame, pass `/opt/dlami/nvme/work/smoke_frames/chunk_01.webp`
to the VLM smoke test.
