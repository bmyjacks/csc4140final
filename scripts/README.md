# EC2 scripts

## Set up the host and pull model weights

Run these on your laptop. Ansible connects as the SSH alias's user and
runs tasks with sudo.

```sh
bash scripts/setup-host.sh
bash scripts/prepare-env.sh
bash scripts/pull-models.sh lingbot
```

`setup-host.sh` runs `infra/setup-host.yaml` to install system tools and
sync the repository. `prepare-env.sh` runs `infra/prepare-env.yaml`
to create the SGLang environment and install its dependencies.

Use `lingbot`, `vlm`, `sfx`, or `all` to select weights to pull from S3.
Extra arguments go to Ansible, e.g. `bash scripts/pull-models.sh all --list-tasks`.

## Run the full demo

Use a running `aws-gpu` host with GPU 0 available. Prepare the host and
environment as above and use `bash scripts/pull-models.sh all`. The SSH user
needs write access to `/opt/dlami/nvme/work/`, the LingBot environment at
`/opt/dlami/nvme/csc4140-venv`, `uv`, and FFmpeg with `libaom-av1` and `libopus`.
Stop any separate model servers, relays, viewer and tunnels first.

From the repository root on your laptop, run one command:

```sh
python3 scripts/demo.py
```

Pelagos is the default. To start elsewhere, pass `--scene lumen-shoal` or
`--scene ember-rift`. The launcher sends the current server code and scene
assets, including uncommitted changes, to a temporary directory on EC2.
No separate sync, client script or additional terminal is needed.

Keep the terminal open. The launcher checks each service before starting
the next one. Once it prints **Ready**, open <http://127.0.0.1:8080/> in one
tab. The SSH session forwards `8765` for video, steering and sounds, and
`8766` for journal captions. Connecting the viewer starts video generation.

Press **Ctrl-C** during startup or gameplay to stop the session. Closing the
browser tab alone leaves the services running. If a service exits, SSH closes
or the laptop stops sending heartbeats for 60 seconds, the supervisor shuts
down the session's process groups. It leaves the EC2 instance, model weights
and environments in place. Startup logs on EC2 are replaced on each run:

```sh
bash scripts/ec2-gpu-ssh.sh -- 'tail -n 30 /opt/dlami/nvme/work/demo-logs/*.log'
```

## Run LingBot in the spaceship

From the laptop, use the `aws-gpu` SSH alias to reach a prepared host with
LingBot weights, GPU 0 free, and FFmpeg with `libaom-av1`. The model and
relay use `/opt/dlami/nvme/csc4140-venv`. The relay needs `msgspec`, Pillow
and `websockets` as specified in [pyproject.toml](../pyproject.toml).

Copy the server files from the current Git commit to
`/opt/dlami/nvme/work/lingbot-relay`:

```sh
bash scripts/ec2-lingbot.sh sync
```

Run each command below in a separate laptop terminal. Wait for the model
to listen on port `30000` before opening the viewer. Skip `model` if LingBot
is already running there.

```sh
bash scripts/ec2-lingbot.sh model
bash scripts/ec2-lingbot.sh relay
bash scripts/ec2-client.sh
```

The relay starts with Pelagos. To choose another [starting scene](../README.md#run-the-same-relay-on-ec2),
use `bash scripts/ec2-lingbot.sh relay --scene lumen-shoal` or
`bash scripts/ec2-lingbot.sh relay --scene ember-rift` for the relay command.

Open [the spaceship](http://127.0.0.1:8080/) in one tab. Connecting starts
generation. **Frame debug → World source** should read **LingBot**. The
ship renders locally while the relay streams AV1 through port `8765`.
The relay accepts one viewer or probe at a time. Close the tab to end
generation and press Ctrl-C in each terminal to stop the services you started.

### Enable sound effects with LingBot

Pull the SFX weights and sync a commit containing `server/sfx`. With LingBot
running, start Stable Audio in a separate terminal. Once port `30002` is ready,
use the following relay command in place of the plain `relay` command above:

```sh
bash scripts/ec2-lingbot.sh sfx
# In another terminal:
bash scripts/ec2-lingbot.sh relay --sfx --scene pelagos
```

The relay requires FFmpeg with `libopus` as well as `libaom-av1`. Open
**Input debug → SFX model** and select **Generate sound** after entering a
prompt. The clip travels over the existing `8765` connection. No separate
Time relay or additional tunnel is required. For Qwen4-generated game sound
prompts, run `bash scripts/ec2-lingbot.sh qwen` in another terminal before
opening the viewer. The relay uses port `30003` directly. The caption service
is only needed for journal photos. Without Qwen4, game sounds use preset prompts.

## Run Photo Analysis on EC2

Prepare the [Qwen4 weights](../README.md#prepare-the-model-host). Qwen4,
LingBot and Stable Audio share GPU 0. Check free memory with `nvidia-smi -i 0`
on EC2 before starting another model. Run `bash scripts/ec2-lingbot.sh sync` from a commit
that includes `server/vlm/captions.py`. Start these in separate laptop
terminals, waiting for Qwen4 to listen on EC2 port `30003` before testing:

```sh
bash scripts/ec2-lingbot.sh qwen
bash scripts/ec2-lingbot.sh captions
```

`qwen` runs `bash server/vlm/launch.sh` on GPU 0.
`captions` runs `python -m server.vlm.captions`
from `/opt/dlami/nvme/work/lingbot-relay` using the relay environment. It
accepts one request at a time on EC2 loopback port `8766`. Keep the model
and caption service private. Only the caption endpoint needs forwarding.

Start the viewer below. If an older client tunnel is running, restart it
to add the caption forward. Take a photo with **F**, then open **J** to verify that the
caption appears below the photograph. Stop either service to check **Retry**.
This works with either World Source and existing entries during a video outage.

## Start the tunnels and the local viewer

The scripts use the `aws-gpu` alias in `~/.ssh/config` for the hostname,
user, key and proxy settings. With the remote relay running, start the
viewer on your laptop:

```sh
bash scripts/ec2-client.sh
```

For another host using your SSH configuration, use `bash scripts/ec2-client.sh --direct ubuntu@YOUR_HOST`.
The script runs the viewer with `uv` and forwards three loopback ports over one SSH
connection. Open the link for the remote relay you're running:

- [LingBot or clock](http://127.0.0.1:8080/) — local 8765 to remote 8765.
- Optional photo analysis — local 8766 to remote 8766.
- [SFX test](http://127.0.0.1:8080/?frames=ws://127.0.0.1:8767/frames) — local 8767 to remote 8767.

Press Ctrl-C to stop the viewer and all forwards.

## Test time mode and SFX on EC2

Run the scripts from the laptop. First copy the current Git commit to
`/opt/dlami/nvme/work/sfx-relay-test` on the GPU instance:

```sh
bash scripts/ec2-sfx.sh sync
```

Then run these in separate terminals. Wait for the model to finish startup
before testing a prompt. The GPU instance needs the Stable Audio weights,
GPU 0 available, and FFmpeg with `libaom-av1` and `libopus`.

```sh
bash scripts/ec2-sfx.sh model
bash scripts/ec2-sfx.sh relay
bash scripts/ec2-client.sh
```

Open [the viewer in Chrome](http://127.0.0.1:8080/?frames=ws://127.0.0.1:8767/frames).
Start the background with **Frame debug → Relay sound → Play sound**, then
submit a prompt in **Input debug → SFX model**. The noise and ticking should
go quiet during the generated clip and resume afterward.

To open a shell on the GPU instance, run `bash scripts/ec2-gpu-ssh.sh`.
