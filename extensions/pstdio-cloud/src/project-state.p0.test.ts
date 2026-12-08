import { expect, test } from "bun:test";
import { cloudCommands } from "./project-state";

test("managed extension source selection offers only loaded and unrestricted project installs", async () => {
  const { run } = cloudCommands["extension-sources"];
  const installed = {
    id: "local-install",
    extensionId: "example.tool",
    displayName: "Local tool",
    enabled: true,
    status: "loaded",
  };
  const ctx = {
    extensions: {
      list: async () => ({
        extensions: [
          installed,
          { ...installed, id: "enforced-install", extensionId: "example.enforced", choiceRestriction: "team-managed" },
          {
            ...installed,
            id: "unknown-install",
            extensionId: "example.unknown",
            choiceRestriction: "policy-unavailable",
          },
          { ...installed, id: "disabled-install", extensionId: "example.disabled", enabled: false },
        ],
        marketplace: [],
      }),
    },
  } as unknown as Parameters<typeof run>[0];

  expect((await run(ctx, {})).map(({ instanceId }) => instanceId)).toEqual(["local-install"]);
});
