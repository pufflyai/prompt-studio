import type { SessionSubmissionInput, SessionSubmissionReceipt } from "@pstdio/sdk/extensions";
import { createMemoryStorage, makeCommandContext } from "@pstdio/sdk/testing";
import { agentIndex } from "./indexes";
import { createAgent } from "./profiles";

export async function routineFixture() {
  const storage = createMemoryStorage();
  await storage.records.defineIndexes([agentIndex]);
  const receipts = new Map<string, SessionSubmissionReceipt>();
  const inputs: SessionSubmissionInput[] = [];
  let loseResponse = false;
  const workspaces: string[] = [];
  const ctx = makeCommandContext({
    storage,
    params: {},
    projectId: "test-project",
    overrides: {
      extensionId: "pstdio.agents",
      account: { projectSyncStatus: async () => ({ state: "local", offlineReady: true }) },
      workspaces: {
        get: async (id) =>
          id === "workspace" || workspaces.includes(id)
            ? { id, projectId: "test-project", rootPath: "/workspace", providerState: "ready" as const }
            : null,
        getDefault: async () => ({ id: "workspace", projectId: "test-project", rootPath: "/workspace" }),
        create: async () => {
          const id = `agent-workspace-${workspaces.length + 1}`;
          workspaces.push(id);
          return { id, rootPath: "/workspace", providerState: "ready" } as never;
        },
        getDevice: async () => ({ deviceId: "device", deviceName: "Local" }),
      },
      sessions: {
        history: {
          search: async () => {
            throw new Error("This fixture has no saved history source.");
          },
          read: async () => {
            throw new Error("This fixture has no saved history source.");
          },
        },
        submissions: {
          get: async ({ key }) => receipts.get(key) ?? null,
          submit: async (input) => {
            let receipt = receipts.get(input.key);
            if (!receipt) {
              const guards = [...(input.precondition ? [input.precondition] : []), ...(input.preconditions ?? [])];
              for (const guard of guards) {
                const record = await storage.records.read(guard.recordId);
                if (!record.exists || record.deleted || record.revision !== guard.revision) {
                  const error = new Error("The saved state changed before session admission.");
                  error.name = "SessionCreateRefused";
                  throw error;
                }
              }
              inputs.push(input);
              receipt = {
                key: input.key,
                projectId: "test-project",
                deviceId: "device",
                sessionId: input.target.kind === "existing" ? input.target.sessionId : `s${inputs.length}`,
                requestId: `r${inputs.length}`,
                status: "running",
                assistantMessageIds: [],
              };
              receipts.set(input.key, receipt);
            }
            if (loseResponse) {
              loseResponse = false;
              throw new Error("lost response");
            }
            return receipt;
          },
        },
        get: async (id) => {
          const target = inputs[Number(id.slice(1)) - 1]?.target;
          return {
            status: "completed",
            lastExit: { cause: "completed" },
            ...(target?.kind === "new" && {
              agent: target.harness?.harnessId,
              workspaceId: target.workspaceId,
              lastSelectedModel: target.harness?.model ?? null,
            }),
          } as never;
        },
      },
    },
  });
  const agent = await createAgent(ctx, {
    name: "Reviewer",
    identity: "Stay precise",
    harness: { harnessId: "pstdio.harness-codex.harness.codex" },
    workspaceId: "workspace",
  });
  return {
    ctx,
    agent,
    receipts,
    inputs,
    workspaces,
    loseResponse: () => {
      loseResponse = true;
    },
  };
}

export function plannerActivity(sessionId: string) {
  return {
    items: [
      {
        id: "change",
        projectId: "test-project",
        resourceType: "session",
        resourceId: sessionId,
        sourceExtensionId: "pstdio.planner",
        eventType: "extension.command",
        actorType: "system" as const,
        actorId: null,
        source: "api" as const,
        createdAt: "2026-12-13T10:00:00Z",
        summary: "Updated PS-148 · Tags",
        payloadJson: {
          metadata: { kind: "planner.ticket-change" },
          related: [{ projectId: "test-project", extensionId: "pstdio.planner", type: "ticket", id: "ticket-id" }],
        },
      },
    ],
    nextCursor: null,
  };
}
