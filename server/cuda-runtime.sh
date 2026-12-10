# PyTorch DLAMIs can bundle CUDA outside /usr/local.
select_cuda_toolkit() {
	local cuda_dir
	for cuda_dir in /opt/pytorch/cuda /usr/local/cuda /usr/local/cuda-13.2; do
		if [[ -x "$cuda_dir/bin/nvcc" && -f "$cuda_dir/include/cuda_runtime_api.h" ]]; then
			export CUDA_HOME="$cuda_dir"
			export FLASHINFER_NVCC="$cuda_dir/bin/nvcc"
			echo "Using CUDA Toolkit at $CUDA_HOME for kernel builds"
			return 0
		fi
	done
	return 1
}

# Provide the unversioned library name used by the SGLang and FlashInfer JIT linkers.
add_cuda_runtime_link() {
	local runtime="$1"
	local link_dir="$2"
	local link="$link_dir/libcudart.so"

	if [[ ! -f "$runtime" ]]; then
		echo "CUDA runtime library not found: $runtime" >&2
		return 1
	fi
	mkdir -p "$link_dir"
	if [[ -L "$link" && "$(readlink "$link")" != "$runtime" ]]; then
		ln -sfn -- "$runtime" "$link"
	elif [[ ! -L "$link" ]]; then
		ln -s -- "$runtime" "$link"
	fi
	export LIBRARY_PATH="$link_dir${LIBRARY_PATH:+:$LIBRARY_PATH}"
	export FLASHINFER_EXTRA_LDFLAGS="-L$link_dir -Wl,-rpath,${runtime%/*}"
	echo "Using CUDA runtime at $runtime for FlashInfer and SGLang JIT"
}
