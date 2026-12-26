# SPDX-License-Identifier: GPL-3.0-only
# SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
#
# Where `npm run build:linux` compiles node-pty and packs the .deb and the .rpm (build.sh).
# Ubuntu 24.04 is the oldest system Erfana supports: what is compiled here also loads on newer ones.
# The same pinned bases as e2e/docker/Dockerfile.
# node:24-bookworm
FROM node:24-bookworm@sha256:925de64a85319052d6971ae81ef2417da956e8a3a2c4a0fac732327970f017f5 AS node

# ubuntu:24.04
FROM ubuntu:24.04@sha256:68ee22004a9109b44973313b02ff7b1de250f1de0f5ecb628d73f579aaff33ac

ENV DEBIAN_FRONTEND=noninteractive LANG=C.UTF-8 LC_ALL=C.UTF-8

RUN printf '%s\n' 'Acquire::Retries "5";' 'Acquire::http::Timeout "20";' 'Acquire::https::Timeout "20";' \
      > /etc/apt/apt.conf.d/80-erfana-retries

# The lib* packages let Electron start: `npm ci` asks it which node-pty build it needs.
RUN apt-get update && apt-get install -y --no-install-recommends \
      ca-certificates git xz-utils \
      libnss3 libatk1.0-0t64 libatk-bridge2.0-0t64 libcups2t64 libdrm2 libgbm1 \
      libgtk-3-0t64 libasound2t64 libxkbcommon0 libxcomposite1 libxdamage1 libxrandr2 \
      libxfixes3 libpango-1.0-0 libcairo2 libglib2.0-0t64 \
      python3.12 python3-setuptools make g++ pkg-config \
      rpm fakeroot dpkg binutils \
    && ln -sf /usr/bin/python3.12 /usr/local/bin/python3

COPY --from=node /usr/local/bin/node /usr/local/bin/node
COPY --from=node /usr/local/lib/node_modules /usr/local/lib/node_modules
RUN ln -sf ../lib/node_modules/npm/bin/npm-cli.js /usr/local/bin/npm \
    && ln -sf ../lib/node_modules/npm/bin/npx-cli.js /usr/local/bin/npx

RUN mkdir -p /tmp/home && chmod a+rwX /tmp/home
WORKDIR /work
