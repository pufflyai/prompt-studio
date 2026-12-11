import { describe, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { HarnessStartInput, SessionMessage } from "@pstdio/sdk/extensions";
import { createOpencodeHarness } from "./harness";
import { ctx, harnessDefaults } from "./harness.test-helpers";
import { type OpencodeServer, startOpencodeServer } from "./opencode-server-process";

describe.if(process.env.INSTALLED_CLI_TESTS === "1")("installed OpenCode instruction discovery", () => {
  test("isolates concurrent frozen files, preserves native discovery and sends task-only user messages across resume", async () => {
    const root = mkdtempSync(join(tmpdir(), "opencode-instructions-"));
    const project = join(root, "project");
    const cwd = join(project, "nested");
    const configured = join(root, "configured.md");
    const paths = ["a", "b"].map((name) => join(root, name, "AGENTS.md"));
    for (const dir of [cwd, join(project, ".git"), ...paths.map((path) => join(path, ".."))])
      mkdirSync(dir, { recursive: true });
    expect(
      spawnSync("git", ["init", "--quiet", "--template=", "--initial-branch=main", project], {
        env: {
          PATH: process.env.PATH,
          HOME: root,
          GIT_CONFIG_NOSYSTEM: "1",
          GIT_CONFIG_GLOBAL: join(root, "empty-git-config"),
        },
      }).status,
    ).toBe(0);
    writeFileSync(join(project, "AGENTS.md"), "PROJECT_DISCOVERY_MARKER");
    writeFileSync(join(cwd, "AGENTS.md"), "NESTED_DISCOVERY_MARKER");
    writeFileSync(configured, "CONFIGURED_DISCOVERY_MARKER");
    paths.forEach((path, index) => {
      writeFileSync(path, `PRIVATE_AGENT_${index}_MARKER\nMEMORY_${index}_MARKER`);
    });
    const captured: Array<{
      input?: Array<{ type?: string; role?: string; content?: Array<{ type?: string; text?: string }> }>;
      instructions?: string;
    }> = [];
    const fixture = Bun.serve({
      hostname: "127.0.0.1",
      port: 0,
      fetch: async (request) => {
        expect(new URL(request.url).pathname).toBe("/v1/responses");
        captured.push(await request.json());
        return new Response(
          `data: ${JSON.stringify({
            type: "response.completed",
            response: {
              id: "response_fixture",
              status: "completed",
              output: [],
              usage: { input_tokens: 10, output_tokens: 1, total_tokens: 11 },
            },
          })}\n\n`,
          { headers: { "content-type": "text/event-stream" } },
        );
      },
    });
    const environment = {
      PATH: process.env.PATH,
      HOME: root,
      ...Object.fromEntries(["DATA", "CONFIG", "STATE", "CACHE"].map((key) => [`XDG_${key}_HOME`, join(root, key)])),
      OPENCODE_CONFIG_CONTENT: JSON.stringify({
        instructions: [configured],
        providers: {
          fixture: {
            package: "@opencode/ai/providers/openai",
            settings: { baseURL: `${fixture.url.href}v1`, apiKey: "synthetic-local-only" },
            models: { fixture: { type: "chat", name: "Fixture", limit: { context: 100_000, output: 1000 } } },
          },
        },
        model: { providerID: "fixture", id: "fixture" },
        policies: [
          { action: "provider.use", resource: "*", effect: "deny" },
          { action: "provider.use", resource: "fixture", effect: "allow" },
        ],
        permissions: [{ permission: "*", pattern: "*", action: "deny" }],
        update: "disable",
        share: "disabled",
        telemetry: false,
      }),
    };
    const servers: OpencodeServer[] = [];
    const privateServers = new Map<string, OpencodeServer>();
    const harness = createOpencodeHarness(harnessDefaults(), {
      startServer: async (options) => {
        const server = await startOpencodeServer({ ...options, port: 0 }, undefined, environment);
        servers.push(server);
        privateServers.set(options.instructionsPath!, server);
        return server;
      },
      serverStore: {
        read: async () => {
          throw new Error("Private launches must not discover shared endpoints");
        },
        write: async () => {},
        clear: async () => {},
      },
    });
    const messages = new Map<string, SessionMessage[]>();
    const task = (index: number) => `  TASK_${index}\r\n \n`;
    const followup = (index: number) => `  FOLLOWUP_${index}\r\n \n`;
    const input = (index: number, prompt: string): HarnessStartInput => ({
      sessionId: `host-${index}`,
      cwd,
      model: "fixture/fixture",
      prompt,
      instructionsPath: paths[index],
      events: { getMessages: () => messages.get(String(index)) ?? [], push: () => {} },
    });
    try {
      const sessions = await Promise.all(paths.map((_, index) => harness.start(ctx, input(index, task(index)))));
      await Promise.all(sessions.map((session) => session.done));
      expect(servers).toHaveLength(2);
      for (const [index, session] of sessions.entries()) {
        const native = await harness.getMessages!(ctx, {
          agentSessionId: session.agentSessionId!,
          cwd,
          instructionsPath: paths[index],
        });
        expect(native.filter((message) => message.role === "user").map((message) => message.parts)).toEqual([
          [{ type: "text", text: task(index) }],
        ]);
        const request = captured.find((body) =>
          body.instructions?.includes(`PRIVATE_AGENT_${index}_MARKER\nMEMORY_${index}_MARKER`),
        );
        expect(request).toBeDefined();
        expect(request!.instructions).not.toContain(`PRIVATE_AGENT_${1 - index}_MARKER`);
        expect(request!.instructions).toContain(`MEMORY_${index}_MARKER`);
        expect(request!.instructions).not.toContain(`MEMORY_${1 - index}_MARKER`);
        for (const marker of ["PROJECT_DISCOVERY_MARKER", "NESTED_DISCOVERY_MARKER", "CONFIGURED_DISCOVERY_MARKER"])
          expect(request!.instructions).toContain(marker);
        expect(request!.input?.filter((item) => item.role === "user")).toEqual([
          { type: "message", role: "user", content: [{ type: "input_text", text: task(index) }] },
        ]);
        if (index === 0) {
          expect(await harness.releaseSession!(ctx, { sessionId: "host-0", instructionsPath: paths[0] })).toBe(true);
          expect(privateServers.get(paths[0]!)!.running).toBe(false);
          expect(privateServers.get(paths[1]!)!.running).toBe(true);
        }
        const resumed = await harness.resume(ctx, {
          ...input(index, followup(index)),
          agentSessionId: session.agentSessionId!,
        });
        await resumed.done;
        const after = await harness.getMessages!(ctx, {
          agentSessionId: session.agentSessionId!,
          cwd,
          instructionsPath: paths[index],
        });
        expect(after.filter((message) => message.role === "user").flatMap((message) => message.parts)).toEqual([
          { type: "text", text: task(index) },
          { type: "text", text: followup(index) },
        ]);
      }
      expect(servers).toHaveLength(3);
      expect(readFileSync(join(project, "AGENTS.md"), "utf8")).toBe("PROJECT_DISCOVERY_MARKER");
      expect(readFileSync(join(cwd, "AGENTS.md"), "utf8")).toBe("NESTED_DISCOVERY_MARKER");
      expect(environment.OPENCODE_CONFIG_CONTENT).not.toContain("PRIVATE_AGENT");
      expect(
        readdirSync(project, { recursive: true })
          .filter((path) => /(?:^|\/)(?:AGENTS|SOUL|MEMORY)\.md$/.test(String(path)))
          .sort(),
      ).toEqual(["AGENTS.md", "nested/AGENTS.md"]);
    } finally {
      await harness.dispose!(ctx);
      expect(servers.every((server) => !server.running)).toBe(true);
      fixture.stop(true);
      rmSync(root, { recursive: true, force: true });
    }
  }, 30_000);
});
