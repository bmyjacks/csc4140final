#!/usr/bin/env bash

gpu_host=aws-gpu

run_playbook() {
	# Override the playbooks' remote_user: root with the SSH alias's user.
	local gpu_user
	gpu_user=$(ssh -G -T "$gpu_host" | awk '$1 == "user" {print $2}')
	[[ -n $gpu_user ]] || return 1
	exec ansible-playbook -i "$gpu_host," -e "ansible_user=$gpu_user" \
		--become "$@"
}
