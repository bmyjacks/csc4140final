# Repository instructions

Keep script configuration simple. Assign known paths and settings directly, for
example `export HF_HOME="/opt/dlami/nvme/hf"`. Add environment-variable
overrides such as `${HF_HOME:-/opt/dlami/nvme/hf}` only when explicitly
requested.

Use `/opt/dlami/nvme/work/` for server working directories and default test
outputs. Create it when needed.
