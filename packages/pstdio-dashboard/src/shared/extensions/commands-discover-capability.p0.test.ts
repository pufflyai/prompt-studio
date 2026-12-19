import { expect, test } from "bun:test";
import { createCommandsDiscoverCapability } from "./commands-discover-capability";
import { registerExtensionTranslationBundles } from "./extension-localization";

test("discovery resolves the provider's labels for the calling project", async () => {
  const extensionId = "acme.search";
  const translations = [{ extensionId, defaultLocale: "en", bundles: { en: { find: "Find items" } } }];
  const registration = registerExtensionTranslationBundles(
    {
      themes: [],
      fileIconThemes: [],
      diagnostics: [],
      translations: [{ extensionId, defaultLocale: "en", bundles: { en: { find: "Previously installed" } } }],
    },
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
    translations[0]!.bundles.en.find = "Updated";
    expect((await discover({ contractId: "acme.owner.contract.search" }))[0]?.title).toBe("Updated");
  } finally {
    registration.dispose();
  }
});

import { contractRef, createWebviewClient, type GuestHost, viewDataEvents } from "@pstdio/sdk/extensions";
import { createHostEventPublisher } from "pstdio-extensions/bridge/host";
import i18n from "@/i18n";
import { publishExtensionEvent } from "./extension-webview-broadcast";
import { subscribeWebviewExtensionEvents } from "./extension-webview-events";

test("a mounted guest rediscovers the remaining localized providers only on its project's change", async () => {
  const contract = contractRef.forExtension({ publisher: "acme", name: "tool" })("search");
  const publisher = createHostEventPublisher();
  const stop = subscribeWebviewExtensionEvents(publisher, "project");
  let enabled = ["acme.mail", "acme.issues"];
  const discover = createCommandsDiscoverCapability("project", {
    async listCommands() {
      return {
        extensionIds: enabled,
        diagnostics: [],
        commands: enabled.map((extensionId) => ({
          extensionId,
          id: `${extensionId}.command.find`,
          localId: "find",
          title: { $l10n: "find" },
          params: {},
        })),
        translations: enabled.map((extensionId) => ({
          extensionId,
          defaultLocale: "en",
          bundles: { en: { find: "Search" }, fr: { find: "Rechercher" } },
        })),
      };
    },
  });
  const host: GuestHost = {
    extensionId: "acme.tool",
    onEvent: (_, listener) => {
      publisher.bind((message) => listener(message.payload));
      return stop;
    },
    call: async <R>(method: string, params?: unknown) => {
      expect(method).toBe("commands.discover");
      return (await discover(params as { contractId: string })) as R;
    },
  };
  const client = createWebviewClient(host);
  const language = i18n.language;
  try {
    await i18n.changeLanguage("fr");
    const before = await client.contracts.discover(contract);
    expect(before.map((entry) => entry.title)).toEqual(["Rechercher", "Rechercher"]);
    const refreshes: Promise<typeof before>[] = [];
    const unsubscribe = client.events.subscribe(viewDataEvents.extensionsChanged, () => {
      refreshes.push(client.contracts.discover(contract));
    });
    enabled = ["acme.mail"];
    publishExtensionEvent({ id: viewDataEvents.extensionsChanged.id, projectId: "unrelated" });
    expect(refreshes).toHaveLength(0);
    publishExtensionEvent({ id: viewDataEvents.extensionsChanged.id, projectId: "project" });
    expect(refreshes).toHaveLength(1);
    expect(await refreshes[0]).toEqual([before[1]]);
    unsubscribe();
  } finally {
    stop();
    await i18n.changeLanguage(language);
  }
});
