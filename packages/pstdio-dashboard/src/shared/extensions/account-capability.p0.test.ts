import { expect, test } from "bun:test";
import type { PstdioClient } from "@pstdio/sdk/client";
import { createAccountAdapter } from "./account-capability";

test("webview account calls without a project id use the webview's project", async () => {
  const requested: string[] = [];
  const account = {
    projectSyncStatus: async (projectId: string) => {
      requested.push(`status:${projectId}`);
      return { state: "synced" as const, offlineReady: true };
    },
    stopProjectSync: async (projectId: string) => {
      requested.push(`local:${projectId}`);
      return { ok: true };
    },
  };
  const capability = createAccountAdapter("project-1", { account } as unknown as Pick<PstdioClient, "account">);

  expect(await capability.projectSyncStatus()).toEqual({ state: "synced", offlineReady: true });
  await capability.stopProjectSync();
  await capability.stopProjectSync("project-2");

  expect(requested).toEqual(["status:project-1", "local:project-1", "local:project-2"]);
});

test("global Cloud settings can select a deployment without gaining project access", async () => {
  const deployment = {
    deploymentOrigin: "https://cloud.example.test",
    managerOrigin: "https://cloud.example.test/accounts",
    activeManagerOrigin: null,
  };
  const account = {
    deployment: async () => deployment,
    selectDeployment: async () => deployment,
  };
  const capability = createAccountAdapter(undefined, { account } as unknown as Pick<PstdioClient, "account">);
  expect(await capability.deployment()).toEqual(deployment);
  expect(await capability.selectDeployment({ deploymentOrigin: deployment.deploymentOrigin })).toEqual(deployment);
  await expect(capability.syncProject("an-unowned-project")).rejects.toThrow("requires a project");
});

test("private data deletion requires confirmation in the owning project", async () => {
  const deleted: string[] = [];
  const read: string[] = [];
  let confirmed = false;
  const client = {
    account: {
      projectPrivacy: {
        status: async (projectId: string) => {
          read.push(projectId);
          return { sealed: false, decisionRequired: false, entries: [] };
        },
        delete: async (projectId: string) => {
          deleted.push(projectId);
        },
      },
    },
  } as unknown as Pick<PstdioClient, "account">;
  const adapter = createAccountAdapter("project-1", client, () => confirmed);

  await expect(adapter.projectPrivacy.status("project-2")).rejects.toThrow("own project");
  expect(await adapter.projectPrivacy.status()).toMatchObject({ entries: [] });
  expect(read).toEqual(["project-1"]);
  await expect(adapter.projectPrivacy.delete()).rejects.toMatchObject({ name: "AbortError" });
  confirmed = true;
  await expect(adapter.projectPrivacy.delete("project-2")).rejects.toThrow("own project");
  await adapter.projectPrivacy.delete();
  expect(deleted).toEqual(["project-1"]);
});
