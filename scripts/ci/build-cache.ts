import { randomUUID } from "node:crypto";
import { appendFileSync, mkdirSync, readFileSync, renameSync, statfsSync, writeFileSync } from "node:fs";
import { link, unlink } from "node:fs/promises";
import { join, resolve } from "node:path";

// Nx's supported HTTP cache protocol stores portable archives. Its local SQLite cache is machine-bound.
export const createBuildCache = (
  directory: string,
  statistics = { hits: 0, misses: 0, stored: 0, existing: 0 },
  reserveBytes = 0,
) => {
  const maxRequestBodySize = 1024 * 1024 * 1024;
  let pendingBytes = 0;
  const canStore = () => {
    if (!reserveBytes) return true;
    try {
      const { bavail, bsize } = statfsSync(directory);
      return bavail * bsize >= reserveBytes + pendingBytes + maxRequestBodySize;
    } catch {
      return false;
    }
  };
  mkdirSync(directory, { recursive: true });
  return Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    maxRequestBodySize,
    async fetch(request) {
      const hash = new URL(request.url).pathname.match(/^\/v1\/cache\/([a-zA-Z0-9_-]+)$/)?.[1];
      if (!hash) return new Response(null, { status: 404 });
      const path = join(directory, `${hash}.tar.gz`);
      if (request.method === "GET") {
        const file = Bun.file(path);
        if (await file.exists()) {
          statistics.hits++;
          return new Response(file);
        }
        statistics.misses++;
        return new Response(null, { status: 404 });
      }
      if (request.method !== "PUT") return new Response(null, { status: 405 });
      // A shared cache may live on a different volume. Skip optional stores when
      // even a maximum-size upload could consume the local review reserve.
      if (!canStore()) return new Response(null, { status: 204 });
      pendingBytes += maxRequestBodySize;
      const temporary = join(directory, `${randomUUID()}.tmp`);
      try {
        await Bun.write(temporary, new Response(request.body));
        await link(temporary, path);
        statistics.stored++;
        return new Response(null, { status: 200 });
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === "EEXIST") {
          statistics.existing++;
          return new Response(null, { status: 409 });
        }
        throw error;
      } finally {
        pendingBytes -= maxRequestBodySize;
        await unlink(temporary);
      }
    },
  });
};

export const publishBuildCacheReady = (path: string, server: { url: string; pid: number }) => {
  // The launcher treats existence as readiness, so publish only the complete descriptor.
  const temporary = `${path}.${randomUUID()}.tmp`;
  writeFileSync(temporary, JSON.stringify(server));
  renameSync(temporary, path);
};

if (import.meta.main) {
  const directory = resolve(".cache/ci-build");
  const ready = join(process.env.RUNNER_TEMP!, "ci-build-cache-ready");
  if (process.argv.includes("--serve")) {
    const server = createBuildCache(directory);
    publishBuildCacheReady(ready, { url: server.url.origin, pid: process.pid });
  } else {
    // unref() releases the parent event loop; detaching also survives Windows shell cleanup.
    // GitHub's runner cleans it up when the job finishes.
    const child = Bun.spawn([process.execPath, import.meta.path, "--serve"], {
      detached: true,
      stdin: "ignore",
      stdout: "ignore",
      stderr: Bun.file(join(process.env.RUNNER_TEMP!, "ci-build-cache.log")),
    });
    child.unref();
    let started = false;
    for (let attempt = 0; attempt < 100; attempt++) {
      if (await Bun.file(ready).exists()) {
        const { url } = JSON.parse(readFileSync(ready, "utf8"));
        appendFileSync(process.env.GITHUB_ENV!, `NX_SELF_HOSTED_REMOTE_CACHE_SERVER=${url}\n`);
        started = true;
        break;
      }
      await Bun.sleep(50);
    }
    if (!started) {
      child.kill();
      throw new Error("The job's build cache did not start; see ci-build-cache.log");
    }
  }
}
