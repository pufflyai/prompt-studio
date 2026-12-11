import { rmSync } from "node:fs";

// Loaded only by the managed, qualified restricted CLI, before provider imports.
const inferenceUrl = process.env.PSTDIO_RESTRICTED_INFERENCE_URL;
const home = process.env.HOME;
if (!inferenceUrl || !home) throw new Error("restricted_execution_unavailable");
const nativeFetch = globalThis.fetch;
let requested = false;
globalThis.fetch = Object.assign(
  (input: Parameters<typeof fetch>[0], init?: Parameters<typeof fetch>[1]) => {
    const request = new Request(input, init);
    if (request.url !== inferenceUrl || request.method !== "POST") throw new Error("restricted_network_denied");
    if (requested) throw new Error("restricted_inference_already_started");
    requested = true;
    return nativeFetch(request, { redirect: "error" });
  },
  {
    preconnect: () => {
      throw new Error("restricted_network_denied");
    },
  },
) as typeof fetch;
const cleanup = () => rmSync(home, { recursive: true, force: true });
process.once("exit", cleanup);
process.once("SIGTERM", () => process.exit(143));
// A replaced/crashed extension worker cannot leave inference running indefinitely.
const parent = process.ppid;
const deadline = Number(process.env.PSTDIO_RESTRICTED_DEADLINE);
if (!Number.isFinite(deadline)) throw new Error("restricted_execution_unavailable");
setInterval(() => {
  try {
    process.kill(parent, 0);
    if (Date.now() >= deadline) process.exit(143);
  } catch {
    process.exit(143);
  }
}, 250).unref();
