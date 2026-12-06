FROM nvidia/cuda:13.5.0-devel-ubuntu26.04

RUN apt-get update && apt-get install -y --no-install-recommends \
    build-essential \
    cmake \
    ninja-build \
    git \
    ca-certificates \
    libcurl4-openssl-dev \
    fish \
    vim \
    tree \
    curl

RUN printf '\numask 022\n' >> /etc/bash.bashrc \
    && printf 'umask 022\n' > /etc/profile.d/umask.sh \
    && mkdir -p /etc/fish/conf.d \
    && printf 'umask 022\n' > /etc/fish/conf.d/umask.fish

COPY --from=ghcr.io/astral-sh/uv:0.13.13 /uv /uvx /bin/

WORKDIR /workspace

CMD ["sleep", "infinity"]
