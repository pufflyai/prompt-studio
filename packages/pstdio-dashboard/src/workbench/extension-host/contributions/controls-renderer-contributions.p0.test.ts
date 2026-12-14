import { expect, test } from "bun:test";
import { createWorkbench, getWorkbenchRenderers } from "../../model";
import { getWorkbenchLocalization } from "../../model/shared/localization";
import { registerWorkbenchExtensionControlsRenderers } from "./controls-renderer-contributions";

test("Settings queries pass the current display language for dynamic labels", async () => {
  const workbench = createWorkbench();
  const calls: unknown[] = [];
  const registration = registerWorkbenchExtensionControlsRenderers(
    {
      workbench,
      projectId: "project",
      executeCommand: async (_id, input) => {
        calls.push(input.params);
        return { groups: [] };
      },
    },
    [{ id: "settings", extensionId: "owner.one", title: "Settings", queryHandlerId: "settings.query" }],
  );
  const renderer = getWorkbenchRenderers(workbench).getControlsRenderer("settings")!;
  const i18n = getWorkbenchLocalization();
  const previous = i18n.language;
  try {
    await i18n.changeLanguage("fr");
    await renderer.executeQuery(undefined, new AbortController().signal, undefined, true);
    expect(calls[0]).toMatchObject({ locale: "fr", supportsCredentialFields: true });
  } finally {
    await i18n.changeLanguage(previous);
    registration.dispose();
  }
});
