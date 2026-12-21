import { describe, expect, test } from "bun:test";
import { join } from "node:path";
import { describeProjectApp } from "../../test-utils/test-project-home";
import type { EndpointApp } from "../../test-utils/test-with-app";
import { writeExtension } from "../extensions/default-extensions-test-fixtures";
import { loadExtensionSource } from "../extensions/extension-runtime";

describeProjectApp("health and diagnostics", (setup) => {
  let handle: EndpointApp;
  let app: EndpointApp["app"];
  let tempRoot: string;
  setup((host, root) => {
    handle = host;
    app = host.app;
    tempRoot = root;
  });
  describe("GET /healthz", () => {
    test("returns ok", async () => {
      const res = await app.request("/healthz");

      expect(res.status).toBe(200);
      expect(await res.json()).toEqual({ ok: true });
    });
  });

  describe("GET /readyz", () => {
    test("returns ready", async () => {
      const res = await app.request("/readyz");

      expect(res.status).toBe(200);

      const body = await res.json();
      expect(body.ok).toBe(true);
      expect(body.checks.database).toBe(true);
      expect(body.checks.storage).toBe(true);
    });
  });

  describe("GET /ping", () => {
    test("returns ok", async () => {
      const res = await app.request("/ping");

      expect(res.status).toBe(200);
      expect(await res.json()).toEqual({ ok: true });
    });
  });

  describe("GET /openapi.json", () => {
    test("returns spec", async () => {
      const res = await app.request("/openapi.json");

      expect(res.status).toBe(200);

      const body = await res.json();
      expect(body.openapi).toBe("3.0.0");
    });
  });

  test("an explicit runtime diagnostic read returns numeric owner counters and heap measurements", async () => {
    const response = await app.request("/diagnostics/performance");
    expect(response.status).toBe(200);
    const reading = await response.json();
    expect(reading.pid).toBe(process.pid);
    expect(reading.heapUsedBytes).toBeGreaterThan(0);
    expect(reading.externalBytes).toBeGreaterThanOrEqual(0);
    expect(reading.counters).toMatchObject({ activeSessions: 0, retainedMessages: 0, queuedEvents: 0 });
  });

  test("extension imports count a single worker read when a stored definition answers subsequent loads", async () => {
    const extensionApiMode = handle.deps.extensionApiMode;
    const imports = async () =>
      (await (await app.request("/diagnostics/performance")).json()).counters.extensionImports;
    const source = join(tempRoot, "extensions", "counted");
    writeExtension(source, "counted", undefined, `^${extensionApiMode.apiVersion}`);
    const before = await imports();
    await loadExtensionSource(source, { extensionApiMode });
    await loadExtensionSource(source, { extensionApiMode });
    expect((await imports()) - before).toBe(1);
  });
});
