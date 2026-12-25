import { describe, expect } from "bun:test";
import { testWithApp } from "../../test-utils/test-with-app";

describe("automation request body limit", () => {
  testWithApp("rejects an oversized public request before machine authentication", async (open) => {
    const created = await open({ host: { kind: "standalone", token: "runtime-token" } });
    try {
      const response = await created.app.request("/v1/projects/project-1/automation-runs", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ commandId: "example.command", input: { payload: "x".repeat(70 * 1024) } }),
      });

      expect(response.status).toBe(413);
    } finally {
      await created.close();
    }
  });
});
