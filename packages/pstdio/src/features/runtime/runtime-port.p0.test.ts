import { expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { bindPreferredRuntimePort, readPreferredRuntimePort, rememberRuntimePort } from "./runtime-port";

test("an owned runtime reuses its origin after exit and falls back when another server owns the port", async () => {
  const root = mkdtempSync(join(tmpdir(), "runtime-origin-"));
  const path = join(root, "runtime.json");
  const bind = (port: number) => Bun.serve({ port, hostname: "127.0.0.1", fetch: () => new Response("public") });
  let server = bindPreferredRuntimePort(readPreferredRuntimePort(path), bind);
  try {
    const first = server.port!;
    rememberRuntimePort(path, `http://127.0.0.1:${first}`);
    await server.stop(true);
    server = bindPreferredRuntimePort(readPreferredRuntimePort(path), bind);
    expect(server.port).toBe(first);
    const contender = bindPreferredRuntimePort(first, bind);
    expect(contender.port).not.toBe(first);
    await contender.stop(true);
  } finally {
    await server.stop(true);
    rmSync(root, { recursive: true, force: true });
  }
});
