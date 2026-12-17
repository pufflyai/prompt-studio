import { expect, test } from "bun:test";
import { createCommandsDiscoverCapability } from "./commands-discover-capability";
import { registerExtensionTranslationBundles } from "./extension-localization";

test("discovery resolves the provider's labels for the calling project", async () => {
  const extensionId = "acme.search";
  const translations = [{ extensionId, defaultLocale: "en", bundles: { en: { find: "Find items" } } }];
  const registration = registerExtensionTranslationBundles(
    { themes: [], fileIconThemes: [], diagnostics: [], translations },
    undefined,
    "p",
  );
  try {
    const discover = createCommandsDiscoverCapability("p", {
      async listCommands(projectId, filter) {
        expect(projectId).toBe("p");
        expect(filter).toEqual({ implements: "acme.owner.contract.search" });
        return {
          commands: [
            {
              extensionId,
              extensionName: "Search",
              id: "acme.search.command.find",
              localId: "find",
              title: { $l10n: "find" },
              params: {},
            },
          ],
          extensionIds: [extensionId],
          diagnostics: [],
          translations,
        };
      },
    });
    expect(await discover({ contractId: "acme.owner.contract.search" })).toEqual([
      {
        commandId: "acme.search.command.find",
        command: { extensionId, kind: "command", id: "find" },
        extensionId,
        extensionName: "Search",
        title: "Find items",
      },
    ]);
  } finally {
    registration.dispose();
  }
});
