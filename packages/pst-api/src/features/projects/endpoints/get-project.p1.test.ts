import { describe, expect } from "bun:test";
import { testEndpoint } from "../../../test-utils/test-with-app";

describe("GET /v1/projects/:id", () => {
  testEndpoint("returns 404 for missing project", async ({ app }) => {
    const res = await app.request("/v1/projects/nonexistent");

    expect(res.status).toBe(404);

    const body = await res.json();
    expect(body.error).toBe("Project not found");
  });
});
