import { expect, test } from "bun:test";
import { l10n, workbenchSlots } from "@pstdio/sdk/extensions";
import extension from "../extension";
import { resolveParams } from "./commands";

test("Channels has one project settings form with Slack setup actions and no standalone admin page", () => {
  expect(extension.settingsPanels).toHaveLength(1);
  const panel = extension.settingsPanels?.[0];
  expect(panel?.slot).toEqual(workbenchSlots.projectSettings);
  const view = extension.views?.find((view) => view.id === panel?.view.id);
  expect(view?.body.kind).toBe("controls");
  expect(extension).not.toHaveProperty("navigationItems");
  expect(extension).not.toHaveProperty("pages");
  expect(extension.commands?.some((command) => command.id === "open-tools")).toBe(false);
  expect(extension.settingsSections).toMatchObject([{ id: "channels", submenuIcon: "MessagesSquare", order: 50 }]);
  expect(panel?.section?.id).toBe("channels");
  expect(view?.title).toBe("Slack");
  expect(view?.icon).toBe("Slack");
  expect(view?.body).toMatchObject({
    refreshEvents: expect.arrayContaining([
      expect.objectContaining({ extensionId: "pstdio.agents", id: "changed" }),
      expect.objectContaining({ extensionId: "pstdio.channels", id: "changed" }),
    ]),
    toolbarActions: [
      { id: "edit-connection", icon: "Pencil" },
      { id: "cancel-connection-edit" },
      {
        id: "add-source",
        icon: "Plus",
        input: { target: { metadata: { confirmOnSubmit: true } } },
        submitLabel: expect.any(String),
      },
      {
        id: "edit-source",
        input: { target: { metadata: { confirmOnSubmit: true } } },
        submitLabel: expect.any(String),
      },
      { id: "remove-source", icon: "Trash2" },
    ],
  });
  expect(JSON.stringify(view?.body)).not.toContain("secondary");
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

test("owner administration is searchable outside Slack settings", () => {
  for (const id of ["deliveries-resolve", "edit-destination"]) {
    const command = extension.commands?.find((command) => command.id === id);
    expect(command).toMatchObject({ requiresOwnerConfirmation: true, palette: [{ group: "Slack" }] });
  }
});
