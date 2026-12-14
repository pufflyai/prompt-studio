# Extend this image with the tools a project needs. Keep the supervisor matched
# to the controller version used by infra/helm/package-cloud.sh.
FROM ghcr.io/pufflyai/pocketcoder/workspace@sha256:d819d47b8ddb9a759b3d636c1c5995b2d0451198989b1159618930f396048537 AS workspace
COPY infra/workspace/job.ts /src/infra/workspace/job.ts
COPY extensions/cloud-workspaces/runtime/command.ts extensions/cloud-workspaces/runtime/source.ts /src/extensions/cloud-workspaces/runtime/
RUN bun build /src/infra/workspace/job.ts --target=bun --outfile=/tmp/job.ts

FROM node:26.7.0-bookworm-slim@sha256:4db36457f406501e6f608802e5da617e5fbd0e80b75901b6a09de1ae5a667d32
RUN apt-get update && apt-get install -y --no-install-recommends git ca-certificates make tar gzip && rm -rf /var/lib/apt/lists/*
COPY --from=workspace /usr/local/bin/bun /usr/local/bin/pocketcoder-supervisor /usr/local/bin/
COPY --from=workspace /opt/pocketcoder/ /opt/pocketcoder/
COPY --from=workspace /tmp/job.ts /opt/pstdio/job.ts
RUN bun --version && git --version
WORKDIR /
USER 10001:10001
CMD ["pocketcoder-supervisor", "supervise", "--launch-input", "/run/pocketcoder/input"]
