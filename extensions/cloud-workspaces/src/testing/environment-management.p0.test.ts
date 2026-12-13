import { expect, test } from "bun:test";
import type { ExtensionConnectionsApi } from "@pstdio/sdk/extensions";
import { makeCommandContext } from "@pstdio/sdk/testing";
import { listEnvironmentsCommand, stopEnvironmentCommand } from "./commands";
import type { Environment } from "./environments";
import { createRunStorage as createMemoryStorage } from "./run-storage-fixture";

const environment = (id: string, purpose: string, project = "owned", state = "ready"): Environment => ({
  id,
  external_id: id,
  state,
  reason_code: null,
  change_cursor: 0,
  created_at: "2026-01-01T00:00:00Z",
  deadline_at: null,
  template: { name: id, version: "1" },
  failure: null,
  metadata: { purpose, pstdio_project_id: project, pstdio_workflow_owner: "cloud-workspaces" },
});

test("project preview environments remain listable and stoppable from the CLI", async () => {
  const stopped: string[] = [];
  const legacy = environment("previous-installation", "remote-testing");
  legacy.metadata = { purpose: "remote-testing", pstdio_project_id: "owned" };
  const request: ExtensionConnectionsApi["request"] = async <TBody>(
    _id: string,
    input: Parameters<ExtensionConnectionsApi["request"]>[1],
  ) => {
    if (input.method === "POST") {
      stopped.push(input.path);
      return { status: 200, headers: {}, body: { id: input.path.split("/")[3], state: "canceled" } as TBody };
    }
    if (input.path.endsWith("/previous-installation")) return { status: 200, headers: {}, body: legacy as TBody };
    const next = input.path.includes("cursor=next");
    return {
      status: 200,
      headers: {},
      body: {
        items: next
          ? [environment("preview", "pstdio-preview"), environment("ended", "pstdio-preview", "owned", "succeeded")]
          : [
              environment("tests", "remote-testing"),
              environment("foreign", "pstdio-preview", "other"),
              environment("unrelated", "another-tool"),
              legacy,
            ],
        next_cursor: next ? null : "next",
      } as TBody,
    };
  };
  const ctx = makeCommandContext({
    storage: createMemoryStorage(),
    projectId: "owned",
    params: {},
    overrides: {
      connections: { request },
      settings: { all: async () => ({ templateVersion: "1", storageBucket: "fixture", signerAccount: "fixture" }) },
    },
  });
  expect((await listEnvironmentsCommand.run(ctx, {})).map((row) => row.id)).toEqual(["tests", "preview"]);
  expect(stopped).toEqual([]);
  await expect(stopEnvironmentCommand.run(ctx, { environment: legacy.id })).rejects.toThrow("Cloud Workspaces");
  await stopEnvironmentCommand.run(ctx, { all: true });
  expect(stopped).toEqual(["/v1/workspaces/tests/cancel", "/v1/workspaces/preview/cancel"]);
});
