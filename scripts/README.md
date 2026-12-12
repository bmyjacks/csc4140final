# Test time mode and SFX through an EC2 jump host

If the jump host has its own key, give it an alias in your laptop's
`~/.ssh/config`:

```sshconfig
Host sfx-jump
    HostName YOUR_JUMP_PUBLIC_DNS_OR_IP
    User ubuntu
    IdentityFile ~/.ssh/your-jump-key.pem
    IdentitiesOnly yes
```

Replace the hostname, user and key path as needed. The scripts take this alias
or a `user@host` that your SSH client can already authenticate to. The jump
host must accept SSH from your laptop and be able to reach SSH on the GPU
instance at `3.110.180.80`. The GPU key stays on your laptop at
`~/Downloads/apsouth1.pem`.

Run the scripts from the laptop. First copy the current Git commit to
`/opt/dlami/nvme/work/sfx-relay-test` on the GPU instance:

```sh
./scripts/ec2-sfx.sh sync sfx-jump
```

Then run these in separate terminals. Wait for the model to finish startup
before testing a prompt. The GPU instance needs the Stable Audio weights,
GPU 0 available, and FFmpeg with `libaom-av1` and `libopus`.

```sh
./scripts/ec2-sfx.sh model sfx-jump
./scripts/ec2-sfx.sh relay sfx-jump
./scripts/ec2-sfx.sh tunnel sfx-jump
```

From the local repo, serve the viewer:

```sh
uv run --locked python -m http.server 8080 --bind 127.0.0.1 --directory client/src/client/web
```

Open [the viewer in Chrome](http://127.0.0.1:8080/?frames=ws://127.0.0.1:8767/frames).
Start the background with **Frame debug → Relay sound → Play sound**, then
submit a prompt in **Input debug → SFX model**. The noise and ticking should
go quiet during the generated clip and resume afterward.

To open a shell on the GPU instance through the same jump host, run
`./scripts/ec2-gpu-ssh.sh sfx-jump`.
