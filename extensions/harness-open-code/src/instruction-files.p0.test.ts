import { expect, test } from "bun:test";
import { ctx } from "./harness.test-helpers";
import { createOpencodeHarnessService } from "./opencode-harness-service";
import { opencodeInstructionEnvironment } from "./opencode-instructions";

test("launch instructions retain native inline settings, permissions and configured files", () => {
  const source = {
    OPENCODE_CONFIG_CONTENT: '{ // native settings\n "instructions": ["original.md"], "policies": [], }',
    HOME: "/original",
    TOKEN: "synthetic",
  };
  const result = opencodeInstructionEnvironment(source, "/private/session/AGENTS.md");
  expect(JSON.parse(result.OPENCODE_CONFIG_CONTENT!)).toEqual({
    instructions: ["original.md", "/private/session/AGENTS.md"],
    policies: [],
  });
  expect(result.HOME).toBe("/original");
  expect(result.TOKEN).toBe("synthetic");
  expect(source.OPENCODE_CONFIG_CONTENT).not.toContain("/private/session");
  expect(() => opencodeInstructionEnvironment({ OPENCODE_CONFIG_CONTENT: "broken" }, "/session/AGENTS.md")).toThrow(
    "native inline config",
  );
});

test("distinct frozen instruction files own isolated servers and cleanup preserves the other scope", async () => {
  let starts = 0;
  const stopped: string[] = [];
  const paths: Array<string | undefined> = [];
  const services = createOpencodeHarnessService({
    startServer: async (options) => {
      paths.push(options.instructionsPath);
      const url = `http://127.0.0.1:${5000 + starts++}`;
      return { running: true, url, dispose: async () => void stopped.push(url) };
    },
    serverStore: { read: async () => "http://unrelated", write: async () => {}, clear: async () => {} },
    pingServer: async () => true,
    isPortOpen: async () => false,
    fetcher: async () => Response.json({ data: [], cursor: {} }),
  });
  const first = { ...ctx, projectId: "first" };
  const second = { ...ctx, projectId: "second" };
  try {
    const a = await services.get(first, "/private/a/AGENTS.md");
    const b = await services.get(second, "/private/b/AGENTS.md");
    expect(await services.get(first, "/private/a/AGENTS.md")).toBe(a);
    expect(a).not.toBe(b);
    await Promise.all([a.getSessionMessages("a"), b.getSessionMessages("b")]);
    expect(paths).toEqual(["/private/a/AGENTS.md", "/private/b/AGENTS.md"]);
    const active = Promise.withResolvers<{ status: "cancelled" }>();
    await services.track(
      second,
      { done: active.promise, stop: () => active.resolve({ status: "cancelled" }) },
      "/private/b/AGENTS.md",
    );
    expect(await services.releaseSession(second, "/private/b/AGENTS.md")).toBe(false);
    expect(await services.releaseSession(first, "/private/a/AGENTS.md")).toBe(true);
    expect(await services.releaseSession(first, "/private/a/AGENTS.md")).toBe(false);
    expect(stopped).toEqual(["http://127.0.0.1:5000"]);
    await b.getSessionMessages("b");
    expect(starts).toBe(2);
  } finally {
    await services.dispose(first);
    await services.dispose(second);
  }
  expect(stopped).toHaveLength(2);
});

test("host calls sharing project identity can release and dispose workers across narrowed contexts", async () => {
  const instance = { ...ctx, projectId: "stable-project" };
  const call = { ...instance, process: { ...instance.process } };
  let stopped = 0;
  const services = createOpencodeHarnessService({
    startServer: async () => ({
      running: true,
      url: "http://127.0.0.1:5000",
      dispose: async () => {
        stopped++;
      },
    }),
    isPortOpen: async () => false,
    fetcher: async () => Response.json({ data: [], cursor: {} }),
  });
  try {
    await (await services.get(call, "/private/stable/AGENTS.md")).getSessionMessages("native");
    expect(await services.releaseSession(instance, "/private/stable/AGENTS.md")).toBe(true);
    expect(stopped).toBe(1);
    await (await services.get({ ...call }, "/private/stable/AGENTS.md")).getSessionMessages("native");
    await services.dispose(instance);
    expect(stopped).toBe(2);
    await expect(services.get({ ...call }, "/private/stable/AGENTS.md")).rejects.toThrow("disposed");
  } finally {
    await services.dispose(instance);
    await services.dispose(call);
  }
});
