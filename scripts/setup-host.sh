#!/usr/bin/env bash
set -euo pipefail

cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.."
source scripts/ec2-config.sh

run_playbook infra/setup-host.yaml "$@"
