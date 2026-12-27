import { expect, mock, test } from "bun:test";
import { OpenAPIHono } from "@hono/zod-openapi";
import type { AppBindings } from "../../types";
import { createAccountRoutes } from "./routes";

test("only a verified owner can forward a personal device approval", async () => {
  const sendDeviceCommand = mock(async () => ({ status: 200, body: { ok: true } }));
  const app = new OpenAPIHono<AppBindings>();
  app.use("*", async (c, next) => {
    c.set("invocationHuman", c.req.header("test-human") === "yes");
    await next();
  });
  app.route("/", createAccountRoutes({ sendDeviceCommand } as unknown as Parameters<typeof createAccountRoutes>[0]));
  const approve = (headers: Record<string, string>) =>
    app.request("/account/projects/p/devices/second/commands", {
      method: "POST",
      headers: { "content-type": "application/json", ...headers },
      body: JSON.stringify({ type: "session.approve", id: "session", input: { id: "tool", decision: "approve" } }),
    });
  expect((await approve({})).status).toBe(400);
  expect((await approve({ "test-human": "yes", "x-pstdio-invocation-token": "agent" })).status).toBe(400);
  expect(sendDeviceCommand).not.toHaveBeenCalled();
  expect((await approve({ "test-human": "yes" })).status).toBe(200);
  expect(sendDeviceCommand).toHaveBeenCalledTimes(1);
});
