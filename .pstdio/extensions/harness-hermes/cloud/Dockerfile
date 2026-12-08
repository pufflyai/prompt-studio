ARG POCKETCODER_WORKSPACE_IMAGE
FROM ${POCKETCODER_WORKSPACE_IMAGE} AS pocketcoder
FROM oven/bun:1.4.4-slim@sha256:1846adf22496bd711036aae8be147e57bdebbaea2e5264e3e0b5af1db187d9a4 AS bun
FROM nousresearch/hermes-agent:v0.23.4@sha256:ef0650d523ee1b5ab32c779acabc446d9936869a9932591553688a62bcf0c42f
USER root
COPY --from=bun /usr/local/bin/bun /usr/local/bin/bun
COPY --from=pocketcoder /opt/pocketcoder/supervisor.js /opt/pocketcoder/supervisor.js
COPY --from=pocketcoder /usr/local/bin/pocketcoder-supervisor /usr/local/bin/pocketcoder-supervisor
COPY cloud/service.ts cloud/descriptor.ts /opt/pstdio-hermes/
COPY skills /opt/pstdio-hermes/skills
RUN bun /opt/pstdio-hermes/descriptor.ts
USER 10001:10001
WORKDIR /tmp
ENTRYPOINT []
CMD ["/usr/local/bin/bun", "/opt/pocketcoder/supervisor.js", "supervise", "--launch-input", "/run/pocketcoder/input"]
