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

## Start both tunnels and the local viewer

The scripts use the `aws-gpu` alias in `~/.ssh/config` for the hostname,
user, key and proxy settings. With the remote relay running, start the
viewer on your laptop:

```sh
bash scripts/ec2-client.sh
```

For another host using your SSH configuration, use `bash scripts/ec2-client.sh --direct ubuntu@YOUR_HOST`.
The script runs the viewer with `uv` and forwards both ports over one SSH
connection. Open the link for the remote relay you're running:

- [LingBot or clock](http://127.0.0.1:8080/) — local 8765 to remote 8765.
- [SFX test](http://127.0.0.1:8080/?frames=ws://127.0.0.1:8767/frames) — local 8767 to remote 8767.

Press Ctrl-C to stop the viewer and both forwards.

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
