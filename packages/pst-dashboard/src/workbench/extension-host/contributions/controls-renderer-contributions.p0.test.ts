import { expect, test } from "bun:test";
import { createWorkbench, getWorkbenchRenderers } from "../../model";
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
    [
      {
        id: "settings",
        extensionId: "owner.one",
        title: "Settings",
        density: "compact",
        queryHandlerId: "settings.query",
      },
    ],
  );
  const renderer = getWorkbenchRenderers(workbench).getControlsRenderer("settings")!;
  expect(renderer.density).toBe("compact");
  await renderer.executeQuery(undefined, new AbortController().signal, undefined, true, "fr");
  await renderer.executeQuery(undefined, new AbortController().signal, undefined, false, "ja");
  expect(calls[0]).toMatchObject({ locale: "fr", supportsCredentialFields: true });
  expect(calls[1]).toMatchObject({ locale: "ja" });
  expect(calls[1]).not.toHaveProperty("supportsCredentialFields");
  registration.dispose();
});
