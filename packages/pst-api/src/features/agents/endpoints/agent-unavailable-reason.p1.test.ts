import { expect, test } from "bun:test";
import { describeProjectApp } from "../../../test-utils/test-project-home";
import type { EndpointApp } from "../../../test-utils/test-with-app";
import {
  createTestHarnessRecord,
  createTestHarnessRegistry,
  testHarnessId,
} from "../../harnesses/test-harness-registry";

const reason = "Example 0.1.0 is too old. Update Example to 0.2.0 or newer.";
describeProjectApp("unavailable agents", (setup) => {
  let handle: EndpointApp;
  setup(
    (host) => {
      handle = host;
    },
    () => ({
      harnessRegistry: createTestHarnessRegistry([
        createTestHarnessRecord("outdated", {
          provider: { detect: () => ({ available: false, version: "0.1.0", reason }) },
        }),
      ]),
    }),
  );
  test("lists an unavailable harness with the reason it gives", async () => {
    const response = await handle.app.request("/v1/agents/query");
    expect(response.status).toBe(200);
    expect((await response.json()).items).toEqual([
      expect.objectContaining({ id: testHarnessId("outdated"), availability: { type: "NOT_FOUND", reason } }),
    ]);
  });

  test("reports the reason when checking one harness", async () => {
    const response = await handle.app.request(`/v1/agents/availability?agent=${testHarnessId("outdated")}`);
    expect(await response.json()).toEqual({ type: "NOT_FOUND", reason });
  });
});
