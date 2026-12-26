import { afterAll, describe, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { HarnessContext } from "@pstdio/sdk/extensions";
import { detectOpencode } from "./detection";
import { createOpencodeHarness } from "./harness";

// Runs the harness against the OpenCode CLI on PATH. CI installs the minimum supported version and,
// before a release, the latest one. Nothing here needs a model or a login.
const enabled = process.env.INSTALLED_CLI_TESTS === "1";
// Keep OpenCode's sessions and settings out of the developer's own OpenCode data.
const home = mkdtempSync(join(tmpdir(), "opencode-home-"));
mkdirSync(join(home, ".opencode", "commands"), { recursive: true });
writeFileSync(
  join(home, "opencode.json"),
  JSON.stringify({ commands: { review: { template: "Review the current changes." } } }),
);
for (const dir of ["DATA", "CONFIG", "STATE", "CACHE"]) process.env[`XDG_${dir}_HOME`] = join(home, dir.toLowerCase());

const run: HarnessContext["process"]["run"] = async (input) => {
  const [command, ...args] = input.command;
  const result = spawnSync(command, args, { encoding: "utf8", env: { ...process.env, ...input.env } });
  return { exitCode: result.status ?? 1, stdout: result.stdout, stderr: result.stderr };
};
const values = new Map<string, unknown>();
const context = {
  process: { run, runOrThrow: run, spawnDetached: async () => ({ pid: 0 }) },
  state: {
    get: async (key: string) => values.get(key),
    set: async (key: string, value: unknown) => void values.set(key, value),
    delete: async (key: string) => void values.delete(key),
  },
  logger: { warn: () => {}, info: () => {}, error: () => {} },
} as unknown as HarnessContext;

describe.if(enabled)("installed OpenCode CLI", () => {
  const harness = createOpencodeHarness();
  afterAll(async () => {
    await harness.dispose!(context);
  });

  test("is detected as supported", async () => {
    expect(await detectOpencode(context)).toMatchObject({ available: true });
  });

  // A cold model lookup initializes OpenCode's catalog before returning any models.
  test("lists its models", async () => {
    expect((await harness.listModels!(context)).length).toBeGreaterThan(0);
  }, 30_000);

  test("keeps native free models available without sign-in", async () => {
    expect((await harness.getAuthentication!(context, { model: "opencode/big-pickle" })).status).toBe("not_required");
  });

  test("starts its server and reads OpenCode's native commands", async () => {
    const state = await harness.getCommandState!(context, { cwd: home });
    // The harness adds /compact itself; every other command comes from the OpenCode server.
    expect(state.commands.length).toBeGreaterThan(1);
  }, 5_000);
});

test.if(enabled)(
  "Supervisor shells keep host routing and can post Activity and Slack with the delegated credential",
  async () => {
    const posts: string[] = [];
    const host = Bun.serve({
      hostname: "127.0.0.1",
      port: 0,
      fetch(req) {
        if (req.headers.get("x-pstdio-invocation-token") !== "test-request") return new Response(null, { status: 403 });
        posts.push(new URL(req.url).pathname);
        return new Response(null, { status: 204 });
      },
    });
    const previous = process.env.PSTDIO_API_URL;
    process.env.PSTDIO_API_URL = host.url.origin;
    writeFileSync(
      join(home, "post.ts"),
      `
    const token=process.env.PSTDIO_INVOCATION_TOKEN;
    if(token!=="test-request" || process.env.PSTDIO_API_URL!==${JSON.stringify(host.url.origin)})process.exit(1);
    for(const path of ["/pstdio.agents/activity/post","/pstdio.channels/post"]){
      await fetch(process.env.PSTDIO_API_URL+path,{method:"POST",headers:{"x-pstdio-invocation-token":token}});
    }
  `,
    );
    // Substitute a native shell invocation for model generation. All environment writes and shell execution are real.
    const provider = createOpencodeHarness(
      { pollIntervalMs: 10 },
      {
        reuseExisting: false,
        fetcher: async (url, init) => {
          const endpoint = new URL(String(url));
          if (endpoint.pathname.endsWith("/message")) return Response.json({ data: [], cursor: {} });
          if (!endpoint.pathname.endsWith("/prompt")) return fetch(url, init);
          endpoint.pathname = endpoint.pathname.replace(/\/prompt$/, "/shell");
          const response = await fetch(endpoint, { ...init, body: JSON.stringify({ command: "bun post.ts" }) });
          return response.ok ? Response.json({ data: { id: "shell" } }) : response;
        },
      },
    );
    try {
      const input = {
        sessionId: "host",
        invocationToken: "test-request",
        cwd: home,
        prompt: "post",
        events: { push: () => {}, getMessages: () => [] },
      };
      const session = await provider.start(context, input);
      await session.done;
      expect(posts).toEqual(["/pstdio.agents/activity/post", "/pstdio.channels/post"]);
    } finally {
      await provider.dispose!(context);
      if (previous === undefined) delete process.env.PSTDIO_API_URL;
      else process.env.PSTDIO_API_URL = previous;
      host.stop(true);
    }
  },
  15000,
);

test.if(enabled && process.platform !== "win32")(
  "a native OpenCode shell proves its session without an invocation environment variable",
  async () => {
    const verifier = Promise.withResolvers<(pids: number[]) => Promise<boolean>>();
    const results: boolean[] = [];
    const host = Bun.serve({
      hostname: "127.0.0.1",
      port: 0,
      async fetch(req) {
        const pid = Number(await req.text());
        const verify = await verifier.promise;
        if (verify) {
          results.push(await verify([process.pid]));
          results.push(await verify([pid]));
        }
        return new Response(null, { status: 204 });
      },
    });
    writeFileSync(
      join(home, "identify.ts"),
      `
    if(process.env.PSTDIO_INVOCATION_TOKEN!==undefined || process.env.OPENCODE_PASSWORD) process.exit(1);
    await fetch("${host.url.origin}",{method:"POST",body:String(process.pid)});
  `,
    );
    const provider = createOpencodeHarness(
      { pollIntervalMs: 10 },
      {
        reuseExisting: false,
        fetcher: async (url, init) => {
          const endpoint = new URL(String(url));
          if (endpoint.pathname.endsWith("/message")) return Response.json({ data: [], cursor: {} });
          if (!endpoint.pathname.endsWith("/prompt")) return fetch(url, init);
          endpoint.pathname = endpoint.pathname.replace(/\/prompt$/, "/shell");
          const response = await fetch(endpoint, {
            ...init,
            body: JSON.stringify({ command: "exec bun identify.ts" }),
          });
          return response.ok ? Response.json({ data: { id: "shell" } }) : response;
        },
      },
    );
    try {
      const input = {
        sessionId: "host",
        invocationToken: "never-expose",
        cwd: home,
        prompt: "identify",
        events: { push: () => {}, getMessages: () => [] },
        async bindCli(pid: number) {
          expect(pid).toBeGreaterThan(1);
        },
      };
      const session = await provider.start(context, input);
      if (!("ownsCliShell" in session) || typeof session.ownsCliShell !== "function") {
        throw new Error("The native OpenCode session did not provide shell verification.");
      }
      const verify = session.ownsCliShell;
      verifier.resolve(async (pids) => verify(pids));
      await session.done;
      expect(results).toEqual([false, true]);
      expect(await verify([process.pid])).toBe(false);
    } finally {
      await provider.dispose!(context);
      host.stop(true);
    }
  },
  15000,
);
