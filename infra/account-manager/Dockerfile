FROM oven/bun:1.4.4 AS build
WORKDIR /build
COPY package.json bun.lock bunfig.toml ./
COPY patches patches
COPY extensions/canvas/patches extensions/canvas/patches
COPY packages/canvas/package.json ./packages/canvas/package.json
COPY services/telemetry/package.json ./services/telemetry/package.json
COPY services/account-manager/package.json ./services/account-manager/package.json
COPY packages/pst-logging/package.json ./packages/pst-logging/package.json
COPY packages/pst-paths/package.json ./packages/pst-paths/package.json
COPY packages/pst-sync-contracts/package.json ./packages/pst-sync-contracts/package.json
RUN bun install --frozen-lockfile --production --filter pst-account-manager
COPY services/account-manager/src ./services/account-manager/src
COPY services/telemetry/src ./services/telemetry/src
COPY packages/pst-logging/src ./packages/pst-logging/src
COPY packages/pst-paths/src ./packages/pst-paths/src
COPY packages/pst-sync-contracts/src ./packages/pst-sync-contracts/src
COPY services/account-manager/scripts/database-migration.ts ./services/account-manager/database-migration.ts
RUN bun build services/account-manager/database-migration.ts --target bun --outfile dist/database-migration.js
COPY services/account-manager/scripts/account-feature.ts ./services/account-manager/scripts/account-feature.ts
RUN bun build services/account-manager/scripts/account-feature.ts --target bun --outfile dist/account-feature.js
RUN bun build services/account-manager/src/server.ts services/account-manager/src/workspace-server.ts services/account-manager/src/workspace-admission-server.ts services/account-manager/src/index.ts services/account-manager/src/environment-access.ts --target bun --outdir dist

FROM oven/bun:1.4.4-slim
WORKDIR /app
COPY --from=build --chown=bun:bun /build/dist ./dist
COPY --chown=bun:bun services/account-manager/drizzle ./drizzle
COPY --chown=bun:bun infra/container-entrypoint.ts ./container-entrypoint.ts
USER bun
EXPOSE 8443
CMD ["bun", "container-entrypoint.ts", "bun", "dist/server.js"]
