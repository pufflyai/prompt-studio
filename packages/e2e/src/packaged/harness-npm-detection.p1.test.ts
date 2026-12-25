import { afterAll, beforeAll, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import cmdShim from "cmd-shim";
import { e2eExtensions } from "../default-extensions";
import { folderProjectInput } from "../helpers/folder-project";
import { logTestPhase } from "../scripts/log-test-phase";
import { installNativeProbeFixture } from "./harness-native-probe-fixture";
import { buildBinary } from "./packaged-helpers";
import { runtimeAuthorization, startPackagedServe, stopProcess } from "./packaged-serve-helpers";
import { PACKAGED_TEST_TIMEOUT } from "./packaged-test-timeout";

beforeAll(buildBinary, 180_000);

const harnesses = [
  { command: "opencode", extension: "harness-open-code", id: "opencode", version: "2.2.5" },
  { command: "codex", extension: "harness-codex", id: "codex", version: "codex-cli 0.157.0" },
  { command: "claude", extension: "harness-claude-code", id: "claude-code", version: "2.1.251 (Claude Code)" },
  { command: "pi", extension: "harness-pi", id: "pi", version: "0.79.0" },
];
const harnessId = (harness: (typeof harnesses)[number]) => `pstdio.${harness.extension}.harness.${harness.id}`;

const installFixtures = async (prefix: string, state: "healthy" | "broken" | "hanging") => {
  for (const harness of harnesses) {
    const bin = join(prefix, "node_modules", harness.command, "bin");
    mkdirSync(bin, { recursive: true });
    const script = join(bin, "cli.cjs");
    let source = `console.error(${JSON.stringify(`\u001b[32m${harness.version}\u001b[0m`)});`;
    if (harness.command === "opencode")
      source =
        state === "broken"
          ? `require('node:fs').writeFileSync(${JSON.stringify(join(prefix, "opencode.pid"))}, String(process.pid)); setInterval(() => {}, 1000);`
          : `console.log(process.argv.includes('--version') ? ${JSON.stringify(harness.version)} : 'opencode/test-model');`;
    if (state === "broken" && (harness.command === "codex" || harness.command === "pi"))
      source = "console.error('broken install'); process.exit(7);";
    if (state === "hanging")
      source = `require('node:fs').writeFileSync(${JSON.stringify(join(prefix, `${harness.command}.pid`))}, String(process.pid)); setInterval(() => {}, 1000);`;
    writeFileSync(script, `#!/usr/bin/env node\n${source}`);
    if (process.platform === "win32") {
      await cmdShim(script, join(prefix, harness.command));
      await installNativeProbeFixture(prefix, harness.command, script);
    } else {
      writeFileSync(join(prefix, harness.command), `#!/bin/sh\nexec "${process.execPath}" "${script}" "$@"\n`, {
        mode: 0o755,
      });
    }
  }
};

const root = mkdtempSync(join(tmpdir(), "packaged-harness-discovery-"));
const prefix = join(root, "User Å Name Tools", "custom-prefix");
let runtime: Awaited<ReturnType<typeof startPackagedServe>>;
let project: { id: string };

const projectHeaders = () => ({ ...runtimeAuthorization(runtime.descriptor), "content-type": "application/json" });
const createProject = async (name: string, agents?: string[]) => {
  const folder = join(root, name);
  mkdirSync(folder);
  const created = await fetch(`${runtime.baseUrl}/v1/projects`, {
    method: "POST",
    headers: projectHeaders(),
    body: JSON.stringify(folderProjectInput({ name, ...(agents ? { agents } : {}) }, folder)),
  });
  expect(created.status).toBe(201);
  return (await created.json()) as { id: string };
};

// Building the npm probe launchers and preparing the project's harness extensions both
// take time on cold runners. Give runtime startup and project preparation separate deadlines.
const HARNESS_SETUP_ALLOWANCE = 120_000;

beforeAll(async () => {
  logTestPhase("install healthy npm harness fixtures");
  await installFixtures(prefix, "healthy");
  runtime = await startPackagedServe(root, {
    PATH: `${prefix}${delimiter}${process.env.PATH}`,
    PSTDIO_DEFAULT_EXTENSIONS: e2eExtensions(...harnesses.map((harness) => harness.extension)),
  });
}, HARNESS_SETUP_ALLOWANCE);

beforeAll(async () => {
  logTestPhase("create project with installed harness extensions");
  project = await createProject("harnesses");
}, HARNESS_SETUP_ALLOWANCE);

afterAll(async () => {
  try {
    if (runtime) await stopProcess(runtime.child);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

const expectProbeExited = async (command: string) => {
  const pid = Number(await Bun.file(join(prefix, `${command}.pid`)).text());
  expect(pid).toBeGreaterThan(0);
  // The process host finishes tree cleanup before returning the timed-out probe.
  try {
    process.kill(pid, 0);
  } catch {
    return;
  }
  throw new Error(`Version probe ${command} PID ${pid} is still alive after its deadline.`);
};

for (const broken of [false, true]) {
  test(
    broken
      ? "refreshes the same project and lists healthy harnesses beside failed and hanging npm probes"
      : "detects all npm harnesses from a custom prefix",
    async () => {
      logTestPhase("replace npm harness fixtures for discovery");
      await installFixtures(prefix, broken ? "broken" : "healthy");
      const started = runtime;
      const headers = projectHeaders();
      // Reuse the same cache key and let the five-second availability TTL expire.
      if (broken) await Bun.sleep(5_001);
      logTestPhase("query harness availability");
      const agents = await fetch(`${started.baseUrl}/v1/agents/query?projectId=${project.id}`, { headers });
      expect(agents.status).toBe(200);
      const result = (await agents.json()).items as Array<{
        id: string;
        availability: { type: string; reason?: string };
      }>;
      expect(result).toHaveLength(harnesses.length);
      for (const harness of harnesses) {
        expect(result).toContainEqual(
          expect.objectContaining({
            id: harnessId(harness),
            availability: expect.objectContaining({
              type: broken && harness.command !== "claude" ? "NOT_FOUND" : "INSTALLED",
            }),
          }),
        );
      }
      if (broken) {
        // The host stops the hanging probe and says why the harness is unavailable.
        const opencode = result.find((agent) => agent.id === harnessId(harnesses[0]));
        expect(opencode?.availability.reason).toMatch(/\S/);
        logTestPhase("verify hanging opencode probe exited");
        await expectProbeExited("opencode");
      }
      if (!broken) {
        logTestPhase("query installed harness models");
        const models = await fetch(
          `${started.baseUrl}/v1/agents/${harnessId(harnesses[0])}/models/query?projectId=${project.id}`,
          { headers },
        );
        expect(models.status).toBe(200);
        expect((await models.json()).items).toEqual([expect.objectContaining({ id: "opencode/test-model" })]);
        const selected = await createProject("selected", [harnessId(harnesses[0])]);
        logTestPhase("query project-selected harnesses");
        const scoped = await fetch(`${started.baseUrl}/v1/agents/query?projectId=${selected.id}`, { headers });
        expect(((await scoped.json()).items as Array<{ id: string }>).map(({ id }) => id)).toEqual([
          harnessId(harnesses[0]),
        ]);
      }
    },
    PACKAGED_TEST_TIMEOUT,
  );
}

test(
  "stops every hanging probe and recovers healthy harness detection",
  async () => {
    for (const harness of harnesses) rmSync(join(prefix, `${harness.command}.pid`), { force: true });
    logTestPhase("install all hanging npm harness fixtures");
    await installFixtures(prefix, "hanging");
    const headers = runtimeAuthorization(runtime.descriptor);
    try {
      const results = await Promise.allSettled(
        harnesses.map(async (harness) => {
          logTestPhase("query hanging harness models");
          const response = await fetch(
            `${runtime.baseUrl}/v1/agents/${harnessId(harness)}/models/query?projectId=${project.id}`,
            { headers, signal: AbortSignal.timeout(4_000) },
          );
          expect(response.status).toBe(200);
          expect((await response.json()).items).toEqual([]);
        }),
      );
      for (const result of results)
        expect(result.status, result.status === "rejected" ? String(result.reason) : undefined).toBe("fulfilled");
      logTestPhase("verify every hanging probe exited");
      await Promise.all(harnesses.map((harness) => expectProbeExited(harness.command)));
      expect(() => process.kill(runtime.descriptor.pid, 0)).not.toThrow();

      logTestPhase("repair all npm harness fixtures");
      await installFixtures(prefix, "healthy");
      // Repaired commands become visible after the existing availability cache expires.
      logTestPhase("wait for harness availability cache expiry");
      await Bun.sleep(5_001);
      logTestPhase("verify repaired harness availability");
      const recovered = await fetch(`${runtime.baseUrl}/v1/agents/query?projectId=${project.id}`, { headers });
      expect(recovered.status).toBe(200);
      const agents = (await recovered.json()).items as Array<{ id: string; availability: { type: string } }>;
      for (const harness of harnesses)
        expect(agents).toContainEqual(
          expect.objectContaining({
            id: harnessId(harness),
            availability: expect.objectContaining({ type: "INSTALLED" }),
          }),
        );
      logTestPhase("verify repaired harness models");
      const models = await fetch(
        `${runtime.baseUrl}/v1/agents/${harnessId(harnesses[0])}/models/query?projectId=${project.id}`,
        {
          headers,
        },
      );
      expect(models.status).toBe(200);
      expect((await models.json()).items).toEqual([expect.objectContaining({ id: "opencode/test-model" })]);
    } finally {
      // A failing regression must not leave fixtures alive after the test runtime exits.
      for (const harness of harnesses) {
        const file = Bun.file(join(prefix, `${harness.command}.pid`));
        if (!(await file.exists())) continue;
        try {
          process.kill(Number(await file.text()), "SIGKILL");
        } catch {}
      }
    }
  },
  PACKAGED_TEST_TIMEOUT,
);
