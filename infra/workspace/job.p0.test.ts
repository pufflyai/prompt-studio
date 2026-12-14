import { expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { runJob } from "./job";

async function execute(command: string, invalid = false) {
  const dir = await mkdtemp(join(tmpdir(), "workspace-job-"));
  const objects = new Map<string, Uint8Array>();
  const server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    async fetch(req) {
      const path = new URL(req.url).pathname;
      if (req.method === "PUT") objects.set(path, new Uint8Array(await req.arrayBuffer()));
      return new Response(objects.get(path));
    },
  });
  try {
    await Bun.write(join(dir, "Makefile"), "check:\n\t@echo project-checked\n");
    const source = Bun.spawnSync(["tar", "-czf", "-", "Makefile"], { cwd: dir });
    objects.set("/source", source.stdout);
    const url = (path: string) => new URL(path, server.url).href;
    const result = await runJob(
      {
        runId: crypto.randomUUID(),
        source: {
          url: url("/source"),
          sha256: invalid ? "0".repeat(64) : new Bun.CryptoHasher("sha256").update(source.stdout).digest("hex"),
        },
        command,
        timeoutSeconds: 10,
        log: { url: url("/log") },
        result: { url: url("/result") },
      },
      dir,
    );
    expect(JSON.parse(new TextDecoder().decode(objects.get("/result")))).toEqual(result);
    return { result, log: new TextDecoder().decode(objects.get("/log")) };
  } finally {
    server.stop(true);
    await rm(dir, { recursive: true, force: true });
  }
}
test("a non-Bun project runs its command and publishes the full log and exit code", async () => {
  const { result, log } = await execute("make check && exit 17");
  expect(result.exitCode).toBe(17);
  expect(log).toContain("project-checked");
});
test("a mismatched source never runs the command", async () => {
  const { result, log } = await execute("echo wrong-source", true);
  expect(result.exitCode).toBeNull();
  expect(log).not.toContain("wrong-source");
  expect(result.error).toContain("digest");
});
