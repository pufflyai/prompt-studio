import { expect, test } from "bun:test";
import { PstdioConnectionError } from "@pstdio/sdk/client";
import { createScopedQueryClient } from "@pstdio/sdk/extensions";
import { defaultPageResourceCodec } from "pstdio-api-contracts/extension-kernel";
import { createWorkbench } from "../../model";
import { getWorkbenchOperations } from "../../model/registries/mutations/operations";
import { type BoardCreationIntent, runCreateOperation } from "./workbench-create-operation";
import { executeWorkbenchExtensionCommand } from "./workbench-extension-command";

const command = { id: "planner.create-ticket", extensionId: "planner", title: "Create ticket" };

test("an uncorrelated create keeps the submitted content and no read can guess its result", async () => {
  const queries = createScopedQueryClient({ runtimeId: "desktop", extensionId: "pstdio" });
  const operations = getWorkbenchOperations(queries);
  const workbench = createWorkbench({ queries });
  const transport = Promise.withResolvers<unknown>();
  let writes = 0;
  const result = executeWorkbenchExtensionCommand(
    {
      projectId: "project",
      workbench,
      operations,
      metadata: { commands: [command] },
      createCommandIds: new Set([command.id]),
      executeCommand: () => {
        writes++;
        return transport.promise;
      },
    },
    command.id,
    { params: { content: "Same title" } },
  );
  const failed = result.catch((error: unknown) => error);
  expect(operations.getSnapshot().pending[0]).toMatchObject({
    status: "queued",
    title: "Create ticket",
    projectId: "project",
  });
  transport.reject(new PstdioConnectionError(new Error("Response lost")));
  const error = await failed;
  expect(error).toMatchObject({ name: "UnresolvedSubmissionError" });
  const entry = operations.getSnapshot().recovery[0];
  expect(entry).toMatchObject({ status: "unknown", canCheck: false, draft: { content: "Same title" } });
  operations.dismiss(entry.id);
  expect(operations.getSnapshot().recovery[0]?.draft).toEqual({ content: "Same title" });
  expect(writes).toBe(1);
  operations.discard(entry.id);
  expect(operations.getSnapshot().recovery).toHaveLength(0);
  await workbench.dispose();
  queries.dispose();
});

test.each(["error", "rejected"] as const)("retains the correct recovery after command outcome %s", async (status) => {
  const queries = createScopedQueryClient({ runtimeId: "desktop", extensionId: "pstdio" });
  const operations = getWorkbenchOperations(queries);
  const workbench = createWorkbench({ queries });
  try {
    const result = executeWorkbenchExtensionCommand(
      {
        projectId: "project",
        workbench,
        operations,
        metadata: { commands: [command] },
        createCommandIds: new Set([command.id]),
        executeCommand: () => ({ outcome: { status, ok: false, reason: "The command could not finish" } }),
      },
      command.id,
      { params: { content: "Original text" } },
    );
    const expected = status === "error" ? "unknown" : "rejected";
    await expect(result).rejects.toMatchObject({
      name: expected === "unknown" ? "UnresolvedSubmissionError" : "CommandOutcomeError",
    });
    expect(operations.getSnapshot().recovery[0]).toMatchObject({
      status: expected,
      canCheck: false,
      draft: { content: "Original text" },
    });
  } finally {
    await workbench.dispose();
    queries.dispose();
  }
});

test("admits the board draft before transport and only reconciles with the returned identity", async () => {
  const queries = createScopedQueryClient({ runtimeId: "desktop", extensionId: "pstdio" });
  const operations = getWorkbenchOperations(queries);
  const board: BoardCreationIntent = {
    viewKey: "filtered-board",
    columnId: "todo",
    title: "Same title",
    openCreatedRow: false,
  };
  const response = Promise.withResolvers<{ id: string }>();
  const read = Promise.withResolvers<void>();
  const reconciling = Promise.withResolvers<void>();
  let writes = 0;
  let admitted = false;
  const result = runCreateOperation(
    operations,
    "project",
    command,
    { content: board.title },
    () => {
      writes++;
      return response.promise;
    },
    {
      board,
      onAdmitted: () => {
        expect(operations.getSnapshot().pending[0]?.intent).toBe(board);
        expect(writes).toBe(0);
        admitted = true;
      },
      originatingRead: {
        key: board.viewKey,
        refresh() {
          reconciling.resolve();
          return read.promise;
        },
      },
    },
  );
  try {
    expect(admitted).toBe(true);
    expect(board.confirmedId).toBeUndefined();
    await expect(runCreateOperation(operations, "project", command, {}, async () => ({}))).rejects.toThrow(
      "already in progress",
    );
    response.resolve({ id: "canonical-ticket" });
    await reconciling.promise;
    expect(operations.getSnapshot().pending[0]?.status).toBe("reconciling");
    expect(board.confirmedId).toBe("canonical-ticket");
    read.resolve();
    await expect(result).resolves.toEqual({ id: "canonical-ticket" });
    expect(operations.getSnapshot().pending).toHaveLength(0);
  } finally {
    response.resolve({ id: "canonical-ticket" });
    read.resolve();
    queries.dispose();
  }
});

test("retains only the artifact publication fields on a lost acknowledgment", async () => {
  const queries = createScopedQueryClient({ runtimeId: "desktop", extensionId: "pstdio" });
  const operations = getWorkbenchOperations(queries);
  const workbench = createWorkbench({ queries });
  const extensionId = "pstdio.artifacts";
  const projectId = "project";
  const command = { id: `${extensionId}.command.publish`, extensionId, title: "Publish artifact", mutating: true };
  const resource = defaultPageResourceCodec.toUri({ type: "artifact", extensionId, projectId, id: "report" });
  const url = `/projects/project/extensions/pstdio.artifacts/artifacts/view?${new URLSearchParams({ resource })}`;
  const fields = { file_path: "reports/weekly.html", favicon: "📊", label: "Weekly", url };
  const connection = Promise.withResolvers<unknown>();
  let admitted = false;
  try {
    const result = executeWorkbenchExtensionCommand(
      { workbench, projectId, operations, metadata: { commands: [command] }, executeCommand: () => connection.promise },
      command.id,
      {
        foreground: true,
        params: { ...fields, url: `${url}&token=private`, authorization: "private", html: "raw content" },
        onAdmitted: () => {
          admitted = true;
        },
      },
    );
    expect(admitted).toBe(true);
    expect(operations.getSnapshot().pending[0]).toMatchObject({ title: "Publish artifact", showPending: true });
    connection.reject(new PstdioConnectionError(new Error("Publication response was lost")));
    await expect(result).rejects.toThrow();
    expect(operations.getSnapshot().recovery[0]).toMatchObject({ status: "unknown", canCheck: false });
    expect(operations.getSnapshot().recovery[0]?.draft).toEqual({ commandId: command.id, ...fields });
  } finally {
    await workbench.dispose();
    queries.dispose();
  }
});

test("acknowledged creation settles while its attachment remains independently in flight", async () => {
  const queries = createScopedQueryClient({ runtimeId: "desktop", extensionId: "pstdio", accountId: "original" });
  const operations = getWorkbenchOperations(queries);
  const attachmentStarted = Promise.withResolvers<void>();
  const attachmentResponse = Promise.withResolvers<void>();
  let attachment: Promise<void> | undefined;
  try {
    const created = runCreateOperation(operations, "project", command, {}, async () => ({ id: "confirmed" }), {
      onCreated: () => {
        attachment = operations
          .submit({
            projectId: "project",
            title: "Attach file to confirmed ticket",
            domain: "resource.attachments",
            subjects: ["confirmed attachment"],
            write: () => {
              attachmentStarted.resolve();
              return attachmentResponse.promise;
            },
          })
          .result.catch(() => {});
      },
    });
    await expect(created).resolves.toEqual({ id: "confirmed" });
    await attachmentStarted.promise;
    queries.setAuthority({ accountId: "other" });
    queries.setAuthority({ accountId: "original" });
    expect(operations.getSnapshot().recovery.map(({ domain, status }) => ({ domain, status }))).toEqual([
      { domain: "resource.attachments", status: "unknown" },
    ]);
    await expect(
      runCreateOperation(operations, "project", command, {}, async () => ({ id: "second" })),
    ).resolves.toEqual({ id: "second" });
    await attachment;
  } finally {
    attachmentResponse.resolve();
    queries.dispose();
  }
});

test("a successful Check again releases the original create draft without replaying the write", async () => {
  const queries = createScopedQueryClient({ runtimeId: "desktop", extensionId: "pstdio" });
  const operations = getWorkbenchOperations(queries);
  let writes = 0;
  let reads = 0;
  let reconciled = 0;
  try {
    const created = runCreateOperation(operations, "project", command, {}, async () => ({ id: String(++writes) }), {
      originatingRead: {
        key: "board",
        refresh() {
          if (++reads === 1) throw new Error("Board temporarily unavailable");
        },
      },
      onReconciled: () => {
        reconciled++;
      },
    });
    await expect(created).rejects.toMatchObject({ name: "UnresolvedSubmissionError" });
    expect(reconciled).toBe(0);
    const [interrupted] = operations.getSnapshot().recovery;
    expect(interrupted).toMatchObject({ status: "unconfirmed", canCheck: true });
    await operations.check(interrupted.id);
    expect(reconciled).toBe(1);
    expect(writes).toBe(1);
    expect(operations.getSnapshot().recovery).toEqual([]);
  } finally {
    queries.dispose();
  }
});

test("retiring a board read after a create acknowledgement does not fence new creations", async () => {
  const queries = createScopedQueryClient({ runtimeId: "desktop", extensionId: "pstdio", accountId: "original" });
  const operations = getWorkbenchOperations(queries);
  const reading = Promise.withResolvers<void>();
  const releaseRead = Promise.withResolvers<void>();
  let settled = 0;
  try {
    const result = runCreateOperation(operations, "project", command, {}, async () => ({ id: "confirmed" }), {
      originatingRead: {
        key: "board",
        refresh() {
          reading.resolve();
          return releaseRead.promise;
        },
      },
      onReconciled() {
        settled++;
      },
    });
    await reading.promise;
    queries.setAuthority({ accountId: "other" });
    await expect(result).rejects.toThrow("authority");
    expect(settled).toBe(1);
    queries.setAuthority({ accountId: "original" });
    expect(operations.getSnapshot().recovery).toMatchObject([
      { status: "unconfirmed", acknowledged: true, canCheck: false },
    ]);
    await expect(
      runCreateOperation(operations, "project", command, {}, async () => ({ id: "second" })),
    ).resolves.toEqual({ id: "second" });
  } finally {
    releaseRead.resolve();
    queries.dispose();
  }
});

test("returning to a Planner authority cannot replay an unconfirmed start", async () => {
  const queries = createScopedQueryClient({ runtimeId: "desktop", extensionId: "pstdio", accountId: "original" });
  const operations = getWorkbenchOperations(queries);
  const workbench = createWorkbench({ queries });
  const command = {
    id: "pstdio.planner.command.start-work",
    extensionId: "pstdio.planner",
    title: "Implement ticket",
    mutating: true,
  };
  const transmitted = Promise.withResolvers<void>();
  const firstReply = Promise.withResolvers<unknown>();
  let writes = 0;
  let admitted = false;
  const run = () =>
    executeWorkbenchExtensionCommand(
      {
        workbench,
        projectId: "project",
        operations,
        metadata: { commands: [command] },
        executeCommand: async () => {
          if (++writes === 1) {
            transmitted.resolve();
            return firstReply.promise;
          }
          return { outcome: { ok: true, status: "success", value: { id: "second" } } };
        },
      },
      command.id,
      {
        foreground: true,
        params: { ticket: "PS-289", agent: { harnessId: "codex", params: { token: "private" } } },
        onAdmitted: () => {
          admitted = true;
        },
      },
    );
  try {
    const first = run();
    const settled = first.catch((error: unknown) => error);
    await transmitted.promise;
    expect(admitted).toBe(true);
    queries.setAuthority({ accountId: "other" });
    queries.setAuthority({ accountId: "original" });
    firstReply.resolve({ outcome: { ok: true, status: "success", value: { id: "first" } } });
    expect(await settled).toBeInstanceOf(Error);
    expect(operations.getSnapshot().pending).toHaveLength(0);
    const [recovery] = operations.getSnapshot().recovery;
    expect(recovery).toMatchObject({ status: "unknown", canCheck: false });
    expect(recovery?.draft).toEqual({ commandId: command.id, ticket: "PS-289", agent: { harnessId: "codex" } });
    await expect(run()).rejects.toThrow("System activity");
    expect(writes).toBe(1);
    operations.discard(recovery.id);
    await expect(run()).resolves.toBeDefined();
    expect(writes).toBe(2);
  } finally {
    firstReply.resolve();
    await workbench.dispose();
    queries.dispose();
  }
});
