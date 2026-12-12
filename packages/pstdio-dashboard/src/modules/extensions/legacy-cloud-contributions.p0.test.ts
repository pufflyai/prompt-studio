import { expect, test } from "bun:test";
import type { ResolvedWorkbenchExtensionMetadata } from "@/shared/extensions/extension-localization";
import { replaceLegacyCloudContributions } from "./legacy-cloud-contributions";
import { metadata } from "./module-test-fixtures";

test("the optional Cloud extension's Teams joins the core Cloud settings group", () => {
  const owner = "pstdio.cloud";
  const input = {
    ...metadata,
    settingsSections: [{ id: `${owner}.settings-section.cloud`, extensionId: owner, title: "Cloud" }],
    settingsPanels: ["cloud", "team"].map((id) => ({
      id: `${owner}.settings-panel.${id}`,
      extensionId: owner,
      view: { extensionId: owner, kind: "view" as const, id: id === "cloud" ? "settings" : "team-settings" },
      slot: { id: "global.settingsPanels" },
      section: { extensionId: owner, kind: "settings-section" as const, id: "cloud" },
    })),
  } satisfies ResolvedWorkbenchExtensionMetadata;
  const next = replaceLegacyCloudContributions(input);
  expect(next.settingsPanels.find(({ id }) => id === `${owner}.settings-panel.team`)?.section).toEqual({
    extensionId: "pstdio",
    kind: "settings-section",
    id: "cloud",
  });
  expect(next.settingsPanels.map(({ id }) => id)).toEqual([`${owner}.settings-panel.team`]);
  expect(next.settingsSections).toEqual([]);
});

test("an older Cloud extension retains the management panel containing its project grants", () => {
  const owner = "pstdio.cloud";
  const input = {
    ...metadata,
    views: [{ ...metadata.views[0]!, id: `${owner}.view.settings`, extensionId: owner, title: "Cloud" }],
    settingsPanels: ["cloud", "team"].map((id) => ({
      id: `${owner}.settings-panel.${id}`,
      extensionId: owner,
      view: { extensionId: owner, kind: "view" as const, id: id === "cloud" ? "settings" : "team-settings" },
      slot: { id: "global.settingsPanels" },
    })),
  } satisfies ResolvedWorkbenchExtensionMetadata;
  const next = replaceLegacyCloudContributions(input);
  expect(next.settingsPanels.find(({ id }) => id === `${owner}.settings-panel.cloud`)?.section).toEqual({
    extensionId: "pstdio",
    kind: "settings-section",
    id: "cloud",
  });
  expect(next.views[0]?.title).toBe("Cloud management");
});

test("hosts without built-in Cloud keep the extension's complete Cloud controls", () => {
  const owner = "pstdio.cloud";
  const input = {
    ...metadata,
    statusBarItems: [
      {
        id: `${owner}.status-bar-item.cloud`,
        extensionId: owner,
        view: { extensionId: owner, kind: "view", id: "status" },
        slot: { id: "statusBar.trailing" },
      },
    ],
    settingsSections: [{ id: `${owner}.settings-section.cloud`, extensionId: owner, title: "Cloud" }],
    settingsPanels: ["cloud", "team"].map((id) => ({
      id: `${owner}.settings-panel.${id}`,
      extensionId: owner,
      view: { extensionId: owner, kind: "view" as const, id: id === "cloud" ? "settings" : "team-settings" },
      slot: { id: "global.settingsPanels" },
      section: { extensionId: owner, kind: "settings-section" as const, id: "cloud" },
    })),
  } satisfies ResolvedWorkbenchExtensionMetadata;
  expect(replaceLegacyCloudContributions(input, false)).toBe(input);
});
