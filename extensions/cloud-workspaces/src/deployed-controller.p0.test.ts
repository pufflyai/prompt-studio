import { expect, test } from "bun:test";
import type { ExtensionConnectionsApi } from "@pstdio/sdk/extensions";
import { deployedStatus, getDeployed } from "./deployed-controller";

const response = (status: number, body: unknown): Pick<ExtensionConnectionsApi, "request"> => ({
  request: async <T>() => ({ status, body: body as T, headers: {} }),
});

test("an expired Kaset session shows how to reconnect the deployed workspace connection", async () => {
  const connections = response(401, { error: "sign_in_again" });
  await expect(getDeployed(connections, "/v1/templates")).rejects.toThrow("Sign in to Kaset again");
  const status = await deployedStatus(connections);
  expect(status.state).toBe("Setup required");
  expect(status.error).toContain("session token");
});

test("direct controller credentials still use the existing authentication guidance", async () => {
  const connections = response(401, { error: { code: "auth.invalid_key" } });
  await expect(getDeployed(connections, "/v1/templates")).rejects.toThrow("Update the deployed controller credential");
  expect((await deployedStatus(response(200, { items: [] }))).state).toBe("Connected");
});

test("a controller without the activity endpoint explains why monitoring is unavailable", async () => {
  await expect(
    getDeployed(response(404, { error: "controller_error" }), "/v1/workspaces/activity?range=hour"),
  ).rejects.toThrow("This PocketCoder controller does not provide workspace activity.");
});
