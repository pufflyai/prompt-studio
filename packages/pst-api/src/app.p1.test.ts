import { describe, expect, setDefaultTimeout, spyOn, test } from "bun:test";
import { DrizzleQueryError } from "drizzle-orm/errors";
import { describeProjectApp } from "./test-utils/test-project-home";
import type { EndpointApp } from "./test-utils/test-with-app";

setDefaultTimeout(10_000);

describeProjectApp("runtime requests", (setup) => {
  let handle: EndpointApp;
  setup((host) => {
    handle = host;
  });
  describe("onError handler", () => {
    test("returns 500 with the error message and stable code for unhandled errors", async () => {
      const stdoutSpy = spyOn(process.stdout, "write").mockReturnValue(true);

      try {
        handle.app.get("/test-error", () => {
          throw new DrizzleQueryError(
            "select 1",
            [],
            Object.assign(new Error("database failure token=hidden"), { code: "23505" }),
          );
        });

        const res = await handle.app.request("/test-error");

        expect(res.status).toBe(500);
        expect(await res.json()).toEqual({ code: "internal_server_error", error: "Failed query: select 1\nparams: " });

        // Verify structured JSON was written to stdout via shared logger.
        const stdoutCalls = stdoutSpy.mock.calls;
        const errorLog = stdoutCalls.find((call) => {
          try {
            const parsed = JSON.parse(call[0] as string);
            return parsed.event === "api.request.error" && parsed.err.message === "Failed query: select 1\nparams: ";
          } catch {
            return false;
          }
        });
        expect(errorLog).toBeDefined();

        const parsed = JSON.parse(errorLog![0] as string);
        expect(parsed.level).toBe(50);
        expect(parsed.err.cause).toMatchObject({ message: "database failure token=[Redacted]", code: "23505" });
        expect(errorLog![0]).not.toContain("hidden");
        expect(parsed.method).toBe("GET");
        expect(parsed.path).toBe("/test-error");
        expect(parsed.status).toBe(500);
      } finally {
        stdoutSpy.mockRestore();
      }
    });
  });

  describe("unsecured extension assets", () => {
    test("allows signed opaque-origin extension assets without runtime transport security", async () => {
      const basePath = handle.deps.extensionWebviewAccess
        .runtimeUrl({ installedExtensionId: "missing", webviewId: "missing" })
        .replace(/\/runtime$/, "");
      const res = await handle.app.request(`http://127.0.0.1:43123${basePath}/runtime`, {
        headers: { origin: "null" },
      });

      expect(res.status).toBe(200);
      expect(res.headers.get("access-control-allow-origin")).toBe("null");
      expect(res.headers.get("access-control-allow-credentials")).toBeNull();
      expect(res.headers.get("vary")).toContain("Origin");
    });
  });

  test("client reports are redacted and bounded per session", async () => {
    const output = spyOn(process.stdout, "write").mockReturnValue(true);
    try {
      const first = crypto.randomUUID();
      const post = (message: string, connectionId = first) =>
        handle.app.request("/v1/client-errors", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            source: "dashboard",
            connectionId,
            message,
            stack: "at render",
            url: "/home",
            appVersion: "test",
            causes: [{ message: "token=private" }],
          }),
        });
      expect((await post("render failure")).status).toBe(204);
      await post("render failure");
      for (let i = 0; i < 31; i++) await post(`other ${i}`);
      await post("render failure", crypto.randomUUID());
      const entries = output.mock.calls
        .map(([line]) => JSON.parse(String(line)))
        .filter((e) => e.event === "client.error");
      expect(entries).toHaveLength(31);
      expect(entries[0].err.cause.message).toBe("token=[Redacted]");
    } finally {
      output.mockRestore();
    }
  });
});
