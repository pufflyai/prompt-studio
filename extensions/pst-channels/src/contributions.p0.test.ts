import { expect, test } from "bun:test";
import { l10n, workbenchSlots } from "@pstdio/sdk/extensions";
import extension from "../extension";
import { resolveParams } from "./commands";

test("Channels has one project settings form and opens Slack tools separately from the command palette", () => {
  expect(extension.settingsPanels).toHaveLength(1);
  const panel = extension.settingsPanels?.[0];
  expect(panel?.slot).toEqual(workbenchSlots.projectSettings);
  const view = extension.views?.find((view) => view.id === panel?.view.id);
  expect(view?.body.kind).toBe("controls");
  expect(extension).not.toHaveProperty("navigationItems");
  expect(extension.commands?.find((command) => command.id === "open-tools")?.palette).toHaveLength(1);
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
