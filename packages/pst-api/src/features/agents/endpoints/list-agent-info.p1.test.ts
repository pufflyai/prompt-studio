import { expect, test } from "bun:test";
import { agentInfoSchema } from "pst-api-contracts";
import { describeProjectApp } from "../../../test-utils/test-project-home";
import type { EndpointApp } from "../../../test-utils/test-with-app";
import {
  createTestHarnessRecord,
  createTestHarnessRegistry,
  testHarnessId,
} from "../../harnesses/test-harness-registry";

describeProjectApp("agent details", (setup) => {
  let handle: EndpointApp;
  setup(
    (host) => {
      handle = host;
    },
    () => ({
      harnessRegistry: createTestHarnessRegistry([
        createTestHarnessRecord("local", {
          provider: {
            capabilities: () => ["Attachments", "SessionFork"],
            params: {
              mode: {
                type: "select",
                options: [{ value: "plan", label: "Plan", localizedLabel: { $l10n: "mode.plan", default: "Plan" } }],
              },
            },
          },
        }),
        createTestHarnessRecord("remote", {
          provider: { capabilities: () => ["SessionReattach"], listModels: undefined },
        }),
      ]),
    }),
  );
  test("lists each harness's capabilities and whether it offers models", async () => {
    const response = await handle.app.request("/v1/agents/query");

    expect(response.status).toBe(200);
    const agents = agentInfoSchema.array().parse((await response.json()).items);
    expect(agents).toEqual([
      expect.objectContaining({
        id: testHarnessId("local"),
        capabilities: ["Attachments", "SessionFork"],
        supportsModels: true,
        params: {
          mode: {
            type: "select",
            options: [{ value: "plan", label: "Plan", localizedLabel: { $l10n: "mode.plan", default: "Plan" } }],
          },
        },
      }),
      expect.objectContaining({
        id: testHarnessId("remote"),
        capabilities: ["SessionReattach"],
        supportsModels: false,
      }),
    ]);
  });
});
