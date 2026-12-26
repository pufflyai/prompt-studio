import { describe, expect, setDefaultTimeout, test } from "bun:test";
import { describeProjectApp } from "./test-utils/test-project-home";
import type { EndpointApp } from "./test-utils/test-with-app";

setDefaultTimeout(10_000);

describeProjectApp("loopback transport", (setup) => {
  let handle: EndpointApp;
  setup(
    (host) => {
      handle = host;
    },
    () => ({ host: { kind: "standalone" } }),
  );
  describe("api without a token", () => {
    test("serves loopback requests without wildcard CORS", async () => {
      const res = await handle.app.request("http://127.0.0.1:19841/v1/projects/query");

      expect(res.status).toBe(200);
      expect(res.headers.get("access-control-allow-origin")).toBeNull();
    });

    test("refuses a page from another site", async () => {
      const res = await handle.app.request("http://127.0.0.1:19841/v1/projects/query", {
        headers: { origin: "https://attacker.example" },
      });

      expect(res.status).toBe(403);
      expect(res.headers.get("access-control-allow-origin")).toBeNull();
    });

    test("refuses a CORS preflight from another site", async () => {
      const res = await handle.app.request("http://127.0.0.1:19841/v1/projects/query", {
        method: "OPTIONS",
        headers: {
          origin: "https://attacker.example",
          "access-control-request-method": "POST",
        },
      });

      expect(res.status).toBe(403);
      expect(res.headers.get("access-control-allow-origin")).toBeNull();
    });

    test("refuses a request whose host is not a loopback name", async () => {
      // A DNS rebinding page reaches 127.0.0.1 under its own host name and counts as same-origin.
      const res = await handle.app.request("http://attacker.example:19841/v1/projects/query", {
        headers: { origin: "http://attacker.example:19841" },
      });

      expect(res.status).toBe(403);
    });

    test("accepts the local development dashboard origin", async () => {
      const res = await handle.app.request("http://127.0.0.1:19841/v1/projects/query", {
        headers: { origin: "http://localhost:5173" },
      });

      expect(res.status).toBe(200);
    });

    test("keeps health checks public for any host", async () => {
      const res = await handle.app.request("http://container.internal:19841/healthz");

      expect(res.status).toBe(200);
    });
  });
});
