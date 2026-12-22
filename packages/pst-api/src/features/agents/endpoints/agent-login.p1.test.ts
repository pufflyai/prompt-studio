import { expect, test } from "bun:test";
import { describeProjectApp } from "../../../test-utils/test-project-home";
import type { EndpointApp } from "../../../test-utils/test-with-app";
import {
  createTestHarnessRecord,
  createTestHarnessRegistry,
  testHarnessId,
} from "../../harnesses/test-harness-registry";

const providers = [
  {
    id: "native",
    label: "Native",
    status: "signed_out" as const,
    canLogout: true,
    methods: [{ id: "oauth", label: "Browser", kind: "oauth" as const }],
  },
];

describeProjectApp("agent account", (setup) => {
  let signedIn = false;
  let handle: EndpointApp;
  setup(
    (host) => {
      handle = host;
    },
    () => ({
      harnessRegistry: createTestHarnessRegistry([
        createTestHarnessRecord("sign-in", {
          provider: {
            detect: () => ({ available: true }),
            getAuthentication: (_ctx, input) => ({
              status: signedIn ? "signed_in" : "signed_out",
              provider: input?.model?.split("/")[0],
              providers,
            }),
          },
        }),
      ]),
    }),
  );
  test("account state is scoped to the selected model and refreshed after a change", async () => {
    const url = `/v1/agents/${testHarnessId("sign-in")}/authentication?model=native/model`;
    const response = await handle.app.request(url);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ status: "signed_out", provider: "native", providers });
    signedIn = true;
    expect(await (await handle.app.request(url)).json()).toMatchObject({ status: "signed_in" });
  });
});
