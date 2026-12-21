import { expect } from "bun:test";
import { testEndpoint } from "../../../test-utils/test-with-app";

testEndpoint("GET /v1/agents/availability returns NOT_FOUND for an unknown agent", async ({ app }) => {
  const res = await app.request("/v1/agents/availability?agent=unknown-agent");

  expect(res.status).toBe(200);

  const body = await res.json();
  expect(body.type).toBe("NOT_FOUND");
});

testEndpoint("GET /v1/agents/availability returns 400 when agent query param is missing", async ({ app }) => {
  const res = await app.request("/v1/agents/availability");

  expect(res.status).toBe(400);
});
