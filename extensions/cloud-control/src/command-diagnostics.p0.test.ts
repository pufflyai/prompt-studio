import { expect, test } from "bun:test";
import extension from "../extension";
import { getDeployed } from "./deployed-controller";
import { openDeployedPreview } from "./deployed-preview";

const workspaceId = "586a6f42-d43f-42cd-b069-d0ea890f0e70";
const secret = "private-controller-response-and-credentials";
async function failureLog(id: string, operation: Promise<unknown>, params = {}, resource?: object) {
  const error = await operation.then(
    () => {
      throw new Error("Expected the command to fail");
    },
    (caught: Error) => caught,
  );
  const fields: object[] = [];
  const hook = extension.hooks!.find((candidate) => candidate.id === `log-failed-${id}`)!;
  await hook.run(
    { logger: { error: (_message: string, data: object) => fields.push(data) } } as never,
    {
      commandId: id,
      invocationId: "invocation",
      params,
      resource,
      error: { ...error, message: error.message },
      reason: error.message,
    } as never,
  );
  expect(fields).toHaveLength(1);
  expect(JSON.stringify(fields)).not.toContain(secret);
  return fields[0];
}

test.each([
  401, 403, 429, 503,
])("logs the numeric controller status %d without copying its response or params", async (status) => {
  const connections = { request: async () => ({ status, body: { message: secret } }) };
  const entry = await failureLog("deployed.monitoring-workspace", getDeployed(connections as never, "/v1/workspaces"), {
    machineId: workspaceId,
    name: secret,
  });
  expect(entry).toMatchObject({ workspaceId, httpStatus: status, cause: "controller_http" });
});

test("records an actionable preview failure and ignores a session resource", async () => {
  const entry = await failureLog(
    "deployed.preview-open",
    Promise.resolve(openDeployedPreview.run({} as never, {})),
    {},
    { type: "session", extensionId: "pstdio", id: workspaceId },
  );
  expect(entry).toMatchObject({ workspaceId: null, cause: "preview_workspace_missing", httpStatus: null });
});

test.each([
  workspaceId,
  `cloud.${"a".repeat(43)}.${workspaceId}`,
])("retains the selected deployed workspace without trusting arbitrary error fields (%s)", async (id) => {
  const entry = await failureLog(
    "deployed.machine-stop",
    Promise.reject(Object.assign(new Error(secret), { failureKind: secret, status: 800 })),
    {},
    { type: "deployed-machine", extensionId: "pstdio.cloud-control", id },
  );
  expect(entry).toMatchObject({ workspaceId, cause: null, httpStatus: null });
});
