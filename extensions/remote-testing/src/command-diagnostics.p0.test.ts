import { expect, test } from "bun:test";
import extension from "../extension";
import { withSourceArchive } from "./source";

const target = "586a6f42-d43f-42cd-b069-d0ea890f0e70";
const session = { type: "session", extensionId: "pstdio", id: "c978a0af-1eb3-40fa-a4c4-a35e57fc9fc2" };
const secret = "private-helper-output-and-credentials";

async function failureLog(id: string, params: object, error: object, resource?: object, phase = "failed") {
  const records: object[] = [];
  const hook = extension.hooks!.find((candidate) => candidate.id === `log-${phase}-${id}`)!;
  await hook.run(
    { logger: { error: (_message: string, data: object) => records.push(data) } } as never,
    {
      commandId: id,
      invocationId: "invocation",
      params,
      resource,
      reason: secret,
      ...(phase === "failed" ? { error } : { data: error }),
    } as never,
  );
  expect(records).toHaveLength(1);
  expect(JSON.stringify(records)).not.toContain(secret);
  return records[0];
}

test("reports the shallow-history cause before any run exists", async () => {
  const process = {
    runOrThrow: async ({ command }: { command: string[] }) => ({
      stdout: command.includes("--is-shallow-repository") ? "true" : "abc123",
      stderr: "",
      exitCode: 0,
    }),
  };
  const error = await withSourceArchive(process as never, "/example", "abc123", async () => {
    throw new Error("Expected shallow history to fail before upload");
  }).catch((failure: Error) => failure);
  expect(error.message).toContain("Unshallow");
  const entry = await failureLog("run", { command: secret }, { ...error, message: error.message });
  expect(entry).toMatchObject({ cause: "shallow_repository", runId: null, workspaceId: null });
});

test("reports the explicit preview workspace and filters helper output", async () => {
  const entry = await failureLog(
    "preview.open",
    { workspaceId: target, helper: secret },
    { message: secret, failureKind: "preview_helper_failed" },
  );
  expect(entry).toMatchObject({ workspaceId: target, runId: null, cause: "preview_helper_failed" });
});

test.each([
  "runs.cancel",
  "runs.show",
  "runs.open-session",
])("%s takes its run ID from the table row, ignoring its session resource", async (id) => {
  expect(await failureLog(id, { rowId: target }, {}, session)).toMatchObject({ runId: target, workspaceId: null });
});

test("environment Stop takes its workspace ID from the table row and ignores unrelated rows", async () => {
  expect(await failureLog("environments.stop", { rowId: target }, {}, session)).toMatchObject({
    workspaceId: target,
    runId: null,
  });
  expect(await failureLog("refresh", { rowId: target }, {}, session)).toMatchObject({ workspaceId: null, runId: null });
});

test("an invalid explicit target cannot be attributed to the fallback workspace, and Stop all has no single target", async () => {
  const workspace = { type: "workspace", extensionId: "pstdio", id: target };
  expect(await failureLog("preview.open", { workspaceId: secret }, {}, workspace)).toMatchObject({ workspaceId: null });
  expect(
    await failureLog("environments.stop", { all: true, environment: target, rowId: target }, {}, workspace),
  ).toMatchObject({ workspaceId: null });
});

test("rejections admit numeric statuses and discard unrecognized causes and arbitrary parameters", async () => {
  expect(
    await failureLog("run", { runId: secret }, { status: 403, failureKind: secret }, undefined, "rejected"),
  ).toMatchObject({ httpStatus: 403, cause: "controller_http", runId: null });
});
