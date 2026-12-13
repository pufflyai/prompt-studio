import { expect, test } from "bun:test";
import { createMemoryStorage } from "@pstdio/sdk/testing";
import { expectRejection } from "../../test-utils/expect-rejection";
import type { ExtensionsRouteDeps } from "../extensions/deps";
import {
  admissionRecordKey,
  policyRecordKey,
  type RestrictedAdmission,
  restrictedScopeKey,
} from "./restricted-session-policy";
import { restrictSessionRun } from "./restricted-session-run";
import { createRestrictedSessionsApi } from "./restricted-sessions";

test("a lost cancellation acknowledgement leaves admission and recovered execution fenced atomically", async () => {
  const storage = createMemoryStorage();
  const records = storage.records;
  const value: RestrictedAdmission = {
    projectId: "project",
    ownerId: "local",
    deviceId: "device",
    extensionId: "pstdio.test",
    key: "review",
    sessionId: "session",
    harnessId: "harness",
    createdAt: new Date().toISOString(),
    gcAfter: new Date(Date.now() + 86400000).toISOString(),
    restriction: { kind: "prompt-only-v1", deadline: new Date(Date.now() + 10000).toISOString(), maxOutputBytes: 1024 },
  };
  const admissionId = records.id(
    admissionRecordKey(
      restrictedScopeKey({
        project_id: value.projectId,
        owner_id: value.ownerId,
        extension_id: value.extensionId,
        key: value.key,
      }),
    ),
  );
  const policyId = records.id(policyRecordKey(value.sessionId!));
  await records.commit({
    operationId: "seed",
    edits: [
      { recordId: admissionId, replace: value },
      { recordId: policyId, replace: value },
    ],
  });
  let localCancellation = false;
  const deps = {
    projectService: { get: async () => ({ id: "project" }) },
    accountService: { status: async () => ({ signInRequired: false, login: null }) },
    workspaceCapacityService: { deviceId: "device" },
    extensionStorageService: {
      open: async () => ({
        scopedRecords: () => ({
          ...records,
          commitIfCurrent: async (change: Parameters<typeof records.commitIfCurrent>[0]) => {
            await records.commitIfCurrent(change);
            throw new Error("lost acknowledgement");
          },
        }),
      }),
    },
    sessionService: {
      get: async () => ({ id: "session", project_id: "project" }),
      cancel: async () => {
        localCancellation = true;
      },
    },
  } as unknown as ExtensionsRouteDeps;
  const api = createRestrictedSessionsApi(deps, { projectId: "project", extensionId: "pstdio.test" });
  await expectRejection(api.cancel({ key: "review" })).toThrow("lost acknowledgement");
  expect(localCancellation).toBe(false);
  expect((await records.read(admissionId)).value).toHaveProperty("cancelledAt");
  expect((await records.read(policyId)).value).toHaveProperty("cancelledAt");
  await expectRejection(
    restrictSessionRun(
      deps,
      {
        sessionId: "session",
        projectId: "project",
        agentId: "harness",
        events: { getMessages: () => [], push: () => {} },
      },
      async () => ["PromptOnlySessions"],
    ),
  ).toThrow("restricted_session_cancelled");
});
