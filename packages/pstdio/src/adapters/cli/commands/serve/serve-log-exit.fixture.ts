import { createLogger } from "pstdio-logging";
import { acquireFileMutationLock } from "pstdio-paths";
import { createServeApp } from "./serve-app";

let fatal: ((error: unknown) => void) | undefined;
const serve = createServeApp({
  createApp: async () => ({ app: { fetch: () => new Response() }, close: async () => {} }),
  isCompiledBinary: () => false,
  loadFilesystemAssets: () => new Map([["index.html", new Blob()]]),
  serve: () => ({}) as ReturnType<typeof Bun.serve>,
  onFatal: (event, listener) => {
    if (event === "uncaughtException") fatal = listener;
  },
  log: () => {},
});
await serve({ port: 19840, host: "127.0.0.1" });
const release = acquireFileMutationLock(process.env.PSTDIO_LOG_PATH!);
createLogger({ service: "pstdio-api" }).error({ event: "relay.live.disconnected" });
setImmediate(release);
fatal!(new Error("test fatal shutdown"));
