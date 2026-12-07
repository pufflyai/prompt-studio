import { expect, test } from "bun:test";
import type { ExtensionConnectionsApi } from "@pstdio/sdk/extensions";
import { deployedStatus, getDeployed } from "./deployed-controller";

const response = (status: number, body: unknown): Pick<ExtensionConnectionsApi, "request"> => ({
  request: async <T>() => ({ status, body: body as T, headers: {} }),
});

test.each([
  { error: "sign_in_again" },
  { error: { code: "auth.invalid_key", details: { reason: "sign_in_again" } } },
])("an expired Kaset session shows how to reconnect the deployed workspace connection", async (body) => {
  const connections = response(401, body);
  await expect(getDeployed(connections, "/v1/templates")).rejects.toThrow("pcd auth logout");
  const status = await deployedStatus(connections);
  expect(status.state).toBe("Setup required");
  expect(status.error).toContain("session token");
});

test("direct controller credentials still use the existing authentication guidance", async () => {
  const connections = response(401, { error: { code: "auth.invalid_key" } });
  await expect(getDeployed(connections, "/v1/templates")).rejects.toThrow("Update the deployed controller credential");
  expect((await deployedStatus(response(200, { items: [] }))).state).toBe("Connected");
});

test.each([
  [404, { error: "controller_error" }],
  [400, { error: { code: "validation.invalid", message: "id: Invalid UUID" } }],
])("a controller without the activity endpoint explains why monitoring is unavailable (%d)", async (status, body) => {
  await expect(getDeployed(response(status, body), "/v1/workspaces/activity?range=hour")).rejects.toThrow(
    "This PocketCoder controller does not provide workspace activity.",
  );
});
