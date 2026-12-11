# syntax=docker/dockerfile:1.19

FROM oven/bun:1.4.4 AS source

WORKDIR /app

# Copy the full workspace so every package.json declared in bun.lock is present.
# Bun follows each target's workspace dependencies from the lockfile.
COPY package.json bun.lock bunfig.toml .npmrc tsconfig.base.json ./
COPY patches patches
COPY packages packages
COPY clients clients
COPY extensions extensions
COPY infra/local/extensions infra/local/extensions
COPY services/relay/package.json services/relay/package.json
COPY services/account-manager/package.json services/account-manager/package.json
COPY services/telemetry/package.json services/telemetry/package.json
# The landing-page build is the only consumer of these documentation link targets.
COPY --exclude=extension-lab/src --exclude=extension-lab/assets .pstdio/extensions .pstdio/extensions
COPY scripts scripts

FROM source AS sdk

RUN bun install --frozen-lockfile --ignore-scripts --filter @pstdio/sdk
RUN bun run --cwd packages/sdk build:js

FROM source AS deps

RUN bun install --frozen-lockfile --ignore-scripts --production --filter pstdio-api
RUN bun run --cwd packages/pstdio-legacy-import postinstall
COPY --from=sdk /app/packages/sdk/dist /app/packages/sdk/dist

# The source stage needs the workspace graph to resolve dependencies. Only host code
# and its installed dependencies enter the runnable image; tools are installed from PSX.
RUN rm -rf /app/extensions /app/.pstdio /app/infra/local/extensions \
    /app/packages/e2e /app/packages/canvas-tests /app/packages/benchmarks /app/packages/workbench-fixture \
    /app/clients /app/scripts /app/bun.lock

FROM source AS starters
ARG PSTDIO_BUILD_RELEASE_CHANNEL
ENV PSTDIO_BUILD_RELEASE_CHANNEL=${PSTDIO_BUILD_RELEASE_CHANNEL}
RUN bun install --frozen-lockfile --ignore-scripts --filter pstdio-api
COPY --from=sdk /app/packages/sdk/dist /app/packages/sdk/dist
RUN bun scripts/build/container-starters.ts


FROM oven/bun:1.4.4-slim AS runner

WORKDIR /app

COPY --from=deps /app /app
COPY --from=starters /app/__test-tmp__/container-starters /app/extension-seed

WORKDIR /app/packages/pstdio-api

ENV NODE_ENV=production
ENV PSTDIO_EXTENSION_SEED_MANIFEST=/app/extension-seed/manifest.json
ENV PORT=3000

EXPOSE 3000

CMD ["bun", "run", "src/server.ts"]
