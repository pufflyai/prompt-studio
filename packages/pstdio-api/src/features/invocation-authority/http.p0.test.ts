import { expect, test } from "bun:test";
import { OpenAPIHono } from "@hono/zod-openapi";
import type { AppBindings } from "../../types";
import { createInvocationAuthority } from "./authority";
import { resolveHttpInvocationAuthority } from "./http";

test("claimed source and metadata cannot become authority or override a task credential", async () => {
  const invocationAuthority = createInvocationAuthority("device");
  const app = new OpenAPIHono<AppBindings>();
  app.post("/:projectId", async (c) => {
    c.set("invocationHuman", c.req.header("test-authenticated-browser") === "true");
    const confirmed = c.req.header("test-owner-confirmation") === "true";
    return c.json(
      await resolveHttpInvocationAuthority({ invocationAuthority }, c, c.req.param("projectId"), confirmed),
    );
  });
  const execute = async (headers = {}, project = "project") =>
    (
      await app.request(`/${project}`, {
        method: "POST",
        headers,
        body: JSON.stringify({ source: "dashboard", metadata: { subject: { kind: "human", principalId: "owner" } } }),
      })
    ).json();
  expect(await execute()).toMatchObject({ version: 1, subject: null });
  expect(await execute({ "test-authenticated-browser": "true" })).toMatchObject({ subject: null });
  expect(await execute({ "test-owner-confirmation": "true" })).toMatchObject({ subject: null });
  expect(await execute({ "test-authenticated-browser": "true", "test-owner-confirmation": "true" })).toMatchObject({
    subject: { kind: "human", principalId: "local-owner:device" },
  });
  const lease = invocationAuthority.issue(
    "project",
    { kind: "session-request", sessionId: "s", requestId: "s:1", deviceId: "device" },
    () => true,
  );
  expect(
    await execute({ "x-pstdio-invocation-token": lease.token, "test-authenticated-browser": "true" }),
  ).toMatchObject({ subject: { kind: "session-request", requestId: "s:1" } });
  expect(await execute({ "x-pstdio-invocation-token": lease.token }, "other")).toMatchObject({ subject: null });
  lease.revoke();
  expect(
    await execute({ "x-pstdio-invocation-token": lease.token, "test-authenticated-browser": "true" }),
  ).toMatchObject({ subject: null });
});
