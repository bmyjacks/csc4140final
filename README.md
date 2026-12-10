# CSC 4140 Final Project

## Demo hardware

The demo runs on an AWS EC2 `g7e.24xlarge` instance with four NVIDIA RTX PRO 6000 GPUs.

| GPU | Demo workload                                |
| --- | -------------------------------------------- |
| `0` | LingBot World video generation               |
| `1` | Reserved for flexible use                    |
| `2` | Qwen4 vision-language model                  |
| `3` | Stable Audio 3 Small SFX and other workloads |

## Service ports

| Port    | Service                            | Endpoint or usage                                                                                                              |
| ------- | ---------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| `30000` | LingBot World video generation     | WebSocket `/v1/realtime_video/generate`, started by [`server/lingbot/launch.sh`](server/lingbot/launch.sh).                    |
| `30001` | Qwen4 vision-language model (VLM)  | HTTP `POST /v1/chat/completions`, started by [`server/vlm/launch.sh`](server/vlm/launch.sh) with thinking disabled by default. |
| `30002` | Stable Audio 3 Small SFX           | HTTP `POST http://127.0.0.1:30002/sfx`, started by [`server/sfx/launch.sh`](server/sfx/launch.sh).                             |
| `8765`  | Local mock relay and WebGPU viewer | Open `http://127.0.0.1:8765`. See the [client README](client/README.md) for launch instructions.                               |

## Prepare the model host

[`infra/prepare-models.yaml`](infra/prepare-models.yaml) sets up the SGLang
environment, pulls the LingBot, Qwen4, and Stable Audio models from S3, then
starts and smoke-tests each service in turn. Leave demo ports `30000`–`30002`
free when running the playbook.

## Test LingBot video generation

With the SGLang environment active, start LingBot:

```bash
./server/lingbot/launch.sh
```

In a second terminal with the same environment active, run the LingBot smoke
test. It requests one chunk and saves its first WebP frame under
`/opt/dlami/nvme/work/smoke_frames/`.

```bash
./server/lingbot/test-lingbot.py
```

## Test Qwen4 frame analysis

After preparing the models, start the VLM on GPU 2 with a Qwen4-compatible
SGLang build on `PATH`:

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
