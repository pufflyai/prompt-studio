import { expect, test } from "bun:test";
import { l10n, workbenchSlots } from "@pstdio/sdk/extensions";
import extension from "../extension";
import { resolveParams } from "./commands";

test("Channels exposes all six tools in the project settings slot without a project navigation entry", () => {
  const section = extension.settingsSections?.find((item) => item.id === "channels");
  expect(section).toBeDefined();
  const panels = extension.settingsPanels?.filter((item) => item.section?.id === section?.id);
  expect(panels?.map((panel) => panel.view.id).sort()).toEqual([
    "bindings",
    "connections",
    "conversations",
    "deliveries",
    "destinations",
    "grants",
  ]);
  for (const panel of panels ?? []) {
    expect(panel.slot).toEqual(workbenchSlots.projectSettings);
    expect(extension.views?.find((view) => view.id === panel.view.id)?.body.kind).toBe("dataTable");
  }
  expect(extension).not.toHaveProperty("navigationItems");
});

test("delivery resolution keeps its stable values and has translated French choices", async () => {
  expect(resolveParams.decision.options).toEqual([
    {
      value: "confirm",
      label: "Confirm the message in Slack",
      localizedLabel: l10n("deliveries.confirm", "Confirm the message in Slack"),
    },
    {
      value: "abandon",
      label: "Abandon this delivery",
      localizedLabel: l10n("deliveries.abandon", "Abandon this delivery"),
    },
  ]);
  expect(extension.translations?.fr).toBeDefined();
  const french = await Bun.file(new URL("../l10n/fr.json", import.meta.url)).json();
  expect(french).toMatchObject({
    "deliveries.confirm": "Confirmer le message dans Slack",
    "deliveries.abandon": "Abandonner cet envoi",
  });
});
