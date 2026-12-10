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
| `30000` | LingBot World video generation     | WebSocket `/v1/realtime_video/generate`, started by [`server/launch-lingbot.sh`](server/launch-lingbot.sh).                    |
| `30001` | Qwen4 vision-language model (VLM)  | HTTP `POST /v1/chat/completions`, started by [`server/vlm/launch.sh`](server/vlm/launch.sh) with thinking disabled by default. |
| `30002` | Stable Audio 3 Small SFX           | HTTP `POST http://127.0.0.1:30002/sfx`, started by [`server/sfx/launch.sh`](server/sfx/launch.sh).                             |
| `8765`  | Local mock relay and WebGPU viewer | Open `http://127.0.0.1:8765`. See the [client README](client/README.md) for launch instructions.                               |

## Analyze LingBot frames with Qwen4

With a Qwen4-compatible SGLang build on `PATH`, prepare the weights and start the VLM on GPU 2:

```bash
bash infra/download-vlm.sh pull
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

With LingBot running, test video generation separately:

```bash
python3 server/test-pipeline.py --chunks 1
```
