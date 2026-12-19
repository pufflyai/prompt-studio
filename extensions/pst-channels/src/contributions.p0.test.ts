import { expect, test } from "bun:test";
import { l10n } from "@pstdio/sdk/extensions";
import extension from "../extension";
import { resolveParams } from "./commands";

test("Channels owns the project settings section", () => {
  expect(extension.settingsSections).toMatchObject([{ id: "channels", submenuIcon: "MessagesSquare", order: 50 }]);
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
