import { describe, expect, test } from "bun:test";
import type { CommandExecutionResult } from "@pstdio/sdk/api";
import type { ExtensionReloadTarget } from "pstdio-api-contracts/extension-host";
import { surfaceWebviewCommandOutcome } from "./webview-command-outcome";

describe("webview command reports", () => {
  test("asks to reload every dependency reported by a failed command", () => {
    const reloads: ExtensionReloadTarget[] = [];
    surfaceWebviewCommandOutcome(
      {
        commandId: "writers.command.runs",
        extensionId: "writers",
        outcome: {
          ok: false,
          status: "error",
          reason: "Command failed",
          diagnostics: [
            {
              code: "extension_reload_required",
              severity: "error",
              message: "The extension needs to be reloaded.",
              extensionId: "dev",
              metadata: { instanceId: "dev-instance" },
            },
            {
              code: "extension_reload_required",
              severity: "error",
              message: "The extension needs to be reloaded.",
              extensionId: "notes",
              metadata: { instanceId: "notes-instance" },
            },
          ],
        },
      },
      () => {},
      (target) => reloads.push(target),
    );
    expect(reloads).toEqual([
      { extensionId: "dev", instanceId: "dev-instance" },
      { extensionId: "notes", instanceId: "notes-instance" },
    ]);
  });

  for (const status of ["error", "rejected"] as const) {
    test(`forwards notices and leaves a ${status} outcome for the caller to report`, () => {
      const notices: unknown[] = [];
      const reloads: ExtensionReloadTarget[] = [];
      surfaceWebviewCommandOutcome(
        {
          commandId: "save",
          extensionId: "notes",
          middlewareTrace: [],
          outcome: {
            ok: false,
            status,
            reason: "Cannot save",
            notices: [{ type: "info", message: "Check your folder" }],
          },
        } as CommandExecutionResult,
        (notice) => notices.push(notice),
        (target) => reloads.push(target),
      );
      expect(notices).toEqual([{ type: "info", title: "Extension notice", description: "Check your folder" }]);
      expect(reloads).toEqual([]);
    });
  }
});
