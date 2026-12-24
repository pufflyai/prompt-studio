import { expect, test } from "bun:test";
import { normalizeOpencodeQuotas, readOpencodeQuotas } from "./quotas";

test("OpenCode reports Go windows and account budgets", () => {
  const result = normalizeOpencodeQuotas({
    data: {
      go: {
        rolling: { percent: 20, limited: false, resetsAt: 1800000000000 },
        weekly: { percent: 100, limited: true, resetsAt: 1800000000000 },
        monthly: { percent: 0, limited: false, resetsAt: 1800000000000 },
      },
      budgets: [{ id: "team", limit: 200, spent: 50, resetsAt: 1800000000000 }],
    },
  });
  expect(result.status).toBe("available");
  expect(result.limits.map((limit) => limit.remainingPercent)).toEqual([80, 0, 100, 75]);
  expect(result.limits[0]?.resetsAt).toBe("2027-01-15T08:00:00.000Z");
  expect(result.limits[1]?.windowMinutes).toBe(10080);
});

test("account budget names do not imply a weekly reset period", () => {
  const result = normalizeOpencodeQuotas({
    data: { budgets: [{ id: "weekly", limit: 100, spent: 25, resetsAt: 1800000000000 }] },
  });
  expect(result.limits[0]?.windowMinutes).toBeUndefined();
});

test("Go windows and identically named budgets keep independent quota identities", () => {
  const reset = 1800000000000;
  const names = ["rolling", "weekly", "monthly"];
  const result = normalizeOpencodeQuotas({
    data: {
      go: Object.fromEntries(names.map((name) => [name, { percent: 20, resetsAt: reset }])),
      budgets: names.map((id) => ({ id, limit: 100, spent: 50, resetsAt: reset })),
    },
  });
  expect(result.limits).toHaveLength(6);
  expect(new Set(result.limits.map((limit) => limit.id)).size).toBe(6);
  expect(result.limits.slice(3).map((limit) => limit.remainingPercent)).toEqual([50, 50, 50]);
});

test("OpenCode reads account limits through the standalone native API and keeps errors private", async () => {
  const commands: string[][] = [];
  const report = await readOpencodeQuotas({
    process: {
      run: async (input: { command: string[] }) => {
        commands.push(input.command.slice(1));
        return { exitCode: 0, stdout: JSON.stringify({ data: null }), stderr: "" };
      },
    },
  } as never);
  expect(commands).toEqual([
    ["api", "GET", "/api/experimental/usage/limits", "--standalone"],
    ["api", "GET", "/api/credential", "--standalone"],
  ]);
  expect(report.status).toBe("unavailable");
  const failed = await readOpencodeQuotas({
    process: { run: async () => ({ exitCode: 1, stdout: "sensitive native output", stderr: "credential" }) },
  } as never);
  expect(JSON.stringify(failed)).not.toContain("credential");
  expect(JSON.stringify(failed)).not.toContain("sensitive native output");
});

const goUsage = {
  usage: {
    rolling: { status: "ok", percent: 1, resetsAt: "2026-12-15T18:00:18.000Z" },
    weekly: { status: "rate-limited", percent: 100, resetsAt: "2026-12-21T00:00:00.000Z" },
    monthly: { status: "ok", percent: 51, resetsAt: "2027-01-04T13:36:25.000Z" },
  },
};

test("a slow standalone startup leaves the remaining time for Go and preserves native budgets on timeout", async () => {
  const timeouts: number[] = [];
  const report = await readOpencodeQuotas({
    process: {
      run: async ({ command, timeoutMs }: { command: string[]; timeoutMs: number }) => {
        timeouts.push(timeoutMs);
        if (command[3] === "/api/credential" || timeoutMs < 12_500) {
          throw new Error(`Command timed out after ${timeoutMs} ms: opencode`);
        }
        await Bun.sleep(10);
        const data = { budgets: [{ id: "team", limit: 100, spent: 20 }] };
        return { exitCode: 0, stdout: JSON.stringify({ data }), stderr: "" };
      },
    },
  } as never);
  expect(report.status).toBe("available");
  expect(report.limits[0]?.remainingPercent).toBe(80);
  expect(timeouts[1]).toBeLessThan(timeouts[0]!);
});

test("a missing OpenCode executable gives installation guidance without exposing its path", async () => {
  const report = await readOpencodeQuotas({
    process: {
      run: async () => {
        throw Object.assign(new Error("Missing /private/path/opencode"), { code: "ENOENT" });
      },
    },
  } as never);
  expect(report.status).toBe("unavailable");
  expect(report.message).toMatch(/install/i);
  expect(report.message).not.toContain("private");
});

test("a standalone timeout is reported without sign-in advice or private command details", async () => {
  const report = await readOpencodeQuotas({
    process: {
      run: async ({ command }: { command: string[] }) => {
        if (command[3] !== "/api/credential") return { exitCode: 0, stdout: '{"data":{"budgets":[]}}', stderr: "" };
        throw new Error("Command timed out after 13000 ms: /private/path/opencode");
      },
    },
  } as never);
  expect(report.status).toBe("unavailable");
  expect(report.message).toMatch(/timed out/i);
  expect(report.message).not.toMatch(/sign-in|private/);
});

const keyedNative = (credentials: unknown[]) => ({
  process: {
    run: async (input: { command: string[] }) => ({
      exitCode: 0,
      stdout: JSON.stringify(input.command[3] === "/api/credential" ? { data: credentials } : { data: null }),
      stderr: "",
    }),
  },
});

test("an OpenCode Go API key reads Go windows when the native endpoint has none", async () => {
  const requests: { url: string; authorization?: string }[] = [];
  const report = await readOpencodeQuotas(
    keyedNative([
      { id: "c1", integrationID: "codex", label: "OAuth", active: true, value: { type: "oauth", access: "other" } },
      { id: "c2", integrationID: "opencode-go", label: "Go", active: true, value: { type: "key", key: "go-key" } },
    ]) as never,
    async (url, init) => {
      requests.push({ url, authorization: new Headers(init.headers).get("authorization") ?? undefined });
      return Response.json(goUsage);
    },
  );
  expect(requests).toEqual([{ url: "https://opencode.ai/zen/go/v1/usage", authorization: "Bearer go-key" }]);
  expect(report.status).toBe("available");
  expect(report.limits.map(({ id, remainingPercent, windowMinutes }) => [id, remainingPercent, windowMinutes])).toEqual(
    [
      ["rolling", 99, 300],
      ["weekly", 0, 10080],
      ["monthly", 49, undefined],
    ],
  );
  expect(report.limits[0]?.resetsAt).toBe("2026-12-15T18:00:18.000Z");
  expect(JSON.stringify(report)).not.toContain("go-key");
});

test("a rejected OpenCode Go key reports how to fix it without exposing the key", async () => {
  const report = await readOpencodeQuotas(
    keyedNative([
      { id: "c2", integrationID: "opencode-go", label: "Go", active: true, value: { type: "key", key: "old-key" } },
    ]) as never,
    async () => Response.json({ error: { code: "api_key_expired", message: "old-key expired" } }, { status: 401 }),
  );
  expect(report.status).toBe("unavailable");
  expect(report.message).toBe("OpenCode Go rejected the saved key. Replace the API key in OpenCode.");
  expect(JSON.stringify(report)).not.toContain("old-key");
});

test("without an OpenCode Go credential the Go usage endpoint is not called", async () => {
  let called = false;
  const report = await readOpencodeQuotas(keyedNative([]) as never, async () => {
    called = true;
    return Response.json(goUsage);
  });
  expect(called).toBe(false);
  expect(report.status).toBe("unavailable");
});
