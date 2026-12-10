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

| Port    | Service                              | Endpoint or usage                                                                                                                                                   |
| ------- | ------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `30000` | LingBot World video generation       | WebSocket `/v1/realtime_video/generate`, started by [`server/launch-lingbot.sh`](server/launch-lingbot.sh).                                                         |
| `30001` | Optional vision-language model (VLM) | HTTP `POST /v1/chat/completions`. This is the example port for `--vlm-url` in [`server/test-pipeline.py`](server/test-pipeline.py); the VLM is launched separately. |
| `30002` | Stable Audio 3 Small SFX             | HTTP `POST http://127.0.0.1:30002/sfx`, started by [`server/sfx/launch.sh`](server/sfx/launch.sh).                                                                  |
| `8765`  | Local mock relay and WebGPU viewer   | Open `http://127.0.0.1:8765`. See the [client README](client/README.md) for launch instructions.                                                                    |
