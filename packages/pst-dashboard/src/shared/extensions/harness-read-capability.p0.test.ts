import { afterAll, beforeAll, expect, test } from "bun:test";
import { createClient } from "@pstdio/sdk/client";
import {
  createMemoryRecentHarnessStorage,
  saveRecentHarnessSelection,
} from "@/shared/command-params/recent-harness-param";
import { createHarnessReadCapability } from "./harness-read-capability";

const paths: string[] = [];
let server: ReturnType<typeof Bun.serve>;

beforeAll(() => {
  server = Bun.serve({
    port: 0,
    fetch(request) {
      const url = new URL(request.url);
      paths.push(url.pathname + url.search);
      if (url.pathname === "/v1/projects/disabled")
        return Response.json({ default_agent_id: "disabled", default_agent_model: "old" });
      if (url.pathname === "/v1/projects/project-one")
        return Response.json({ default_agent_id: "codex", default_agent_model: "small" });
      if (url.pathname === "/v1/agents/query")
        return Response.json({
          items: [
            { id: "codex", name: "Codex", supportsModels: true, availability: { type: "INSTALLED" } },
            { id: "claude", name: "Claude", supportsModels: true, availability: { type: "INSTALLED" } },
          ],
          nextCursor: null,
        });
      if (url.pathname === "/v1/agents/codex/models/query")
        return Response.json({ items: [{ id: "small" }, { id: "large", isDefault: true }], nextCursor: null });
      if (url.pathname === "/v1/agents/claude/models/query")
        return Response.json({ items: [{ id: "opus", isDefault: true }], nextCursor: null });
      if (url.pathname.endsWith("/params")) {
        const model = url.searchParams.get("model");
        return Response.json({
          schema: { effort: { type: "select", options: [{ label: model ?? "harness", value: "high" }] } },
          defaults: { effort: "high" },
        });
      }
      return new Response("Unknown endpoint", { status: 404 });
    },
  });
});

afterAll(() => server.stop(true));

const createRead = (storage = createMemoryRecentHarnessStorage()) =>
  createHarnessReadCapability("project-one", { client: createClient({ baseUrl: server.url.href }), storage });

test("embedded harness controls read options for the model they select", async () => {
  const read = createRead();
  expect(await read({})).toMatchObject({
    selection: { harnessId: "codex", model: "small" },
    schema: { effort: { options: [{ label: "small" }] } },
  });
  expect(await read({ harnessId: "codex", model: "large" })).toMatchObject({
    selection: { harnessId: "codex", model: "large" },
    schema: { effort: { options: [{ label: "large" }] } },
  });
  expect(await read({ harnessId: "codex", model: "retired" })).toMatchObject({
    selection: { harnessId: "codex", model: "small" },
    schema: { effort: { options: [{ label: "small" }] } },
  });
  expect(paths).toContain("/v1/agents/query?projectId=project-one");
  expect(paths).toContain("/v1/agents/codex/models/query?projectId=project-one");
});

test("embedded harness controls open on the project's last-used harness like the native field", async () => {
  const storage = createMemoryRecentHarnessStorage();
  saveRecentHarnessSelection("project-one", { harnessId: "claude", model: "opus" }, storage);
  expect(await createRead(storage)({})).toMatchObject({ selection: { harnessId: "claude", model: "opus" } });
});

test("embedded harness controls restore the last model for a selected harness", async () => {
  const storage = createMemoryRecentHarnessStorage();
  saveRecentHarnessSelection("project-one", { harnessId: "claude", model: "opus" }, storage);
  saveRecentHarnessSelection("project-one", { harnessId: "codex", model: "large" }, storage);

  expect(await createRead(storage)({ harnessId: "claude", model: "" })).toMatchObject({
    selection: { harnessId: "claude", model: "opus" },
  });
});

test("project defaults ignore browser history without changing regular harness pickers", async () => {
  const storage = createMemoryRecentHarnessStorage();
  saveRecentHarnessSelection("project-one", { harnessId: "codex", model: "large" }, storage);
  saveRecentHarnessSelection("project-one", { harnessId: "claude", model: "opus" }, storage);
  const read = createRead(storage);
  expect(await read({ preferProjectDefault: true })).toMatchObject({
    usedProjectDefaults: true,
    selection: { harnessId: "codex", model: "small" },
    defaults: { effort: "high" },
  });
  expect(await read({})).toMatchObject({ selection: { harnessId: "claude", model: "opus" } });
});

test("a missing project default never silently selects a different provider", async () => {
  const read = createHarnessReadCapability("disabled", { client: createClient({ baseUrl: server.url.href }) });
  const result = await read({ preferProjectDefault: true });
  expect(result).toMatchObject({ usedProjectDefaults: true, models: [] });
  expect(result).not.toHaveProperty("selection");
});
