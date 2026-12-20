import { expect, test } from "bun:test";
import { workbenchSlots } from "@pstdio/sdk/extensions";
import extension from "../extension";

test("Channels has one project settings form with Slack setup actions and no standalone admin page", () => {
  expect(extension.settingsPanels).toHaveLength(1);
  const panel = extension.settingsPanels?.[0];
  expect(panel?.slot).toEqual(workbenchSlots.projectSettings);
  const view = extension.views?.find((view) => view.id === panel?.view.id);
  expect(view?.body.kind).toBe("controls");
  expect(extension).not.toHaveProperty("navigationItems");
  expect(extension).not.toHaveProperty("pages");
  expect(extension.commands?.some((command) => command.id === "open-tools")).toBe(false);
  expect(panel?.section?.extensionId).toBe("pstdio.channels");
  expect(panel?.section?.id).toBe("channels");
  expect(view?.title).toBe("Slack");
  expect(view?.icon).toBe("Slack");
  expect(view?.body).toMatchObject({
    refreshEvents: expect.arrayContaining([
      expect.objectContaining({ extensionId: "pstdio.agents", id: "changed" }),
      expect.objectContaining({ extensionId: "pstdio.channels", id: "changed" }),
    ]),
    toolbarActions: [
      { id: "edit-connection", icon: "Pencil", command: { extensionId: "pstdio.channels", id: "edit-connection" } },
      { id: "cancel-connection-edit", command: { extensionId: "pstdio.channels", id: "cancel-connection-edit" } },
      {
        id: "add-source",
        icon: "Plus",
        input: { respond: { defaultValue: "threads" }, target: { metadata: { confirmOnSubmit: true } } },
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
