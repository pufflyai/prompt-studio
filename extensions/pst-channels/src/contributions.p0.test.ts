import { expect, test } from "bun:test";
import { l10n } from "@pstdio/sdk/extensions";
import extension from "../extension";
import { resolveParams } from "./commands";

test("the shared Go layer uses the same destination as the Channels navigation item", () => {
  const page = extension.navigationItems?.find((item) => item.id === "channels");
  expect(page?.action.kind).toBe("page");
  expect(extension.keybindings?.find((item) => item.id === "go-channels")).toMatchObject({
    layer: "go",
    key: "C",
    sticky: true,
    action: page?.action,
  });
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
