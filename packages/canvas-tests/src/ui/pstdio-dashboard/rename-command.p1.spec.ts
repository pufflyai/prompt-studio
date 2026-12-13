import { expect, test } from "@playwright/test";
import { openCanvasPreview } from "../preview";

// Critical: rename keeps keyboard focus and the extension's explicit action label.
for (const custom of [false, true]) {
  test(`rename ${custom ? "preserves the extension's localized action label" : "defaults to Save with immediate keyboard input"}`, async ({
    page,
  }) => {
    const preview = await openCanvasPreview(
      page,
      "packages/pstdio-workbench/src/react/command-palette/command-params-dialog.canvas.tsx#RenameNoteWithPendingSave",
    );
    if (custom) await preview.getByRole("button", { name: "Use extension-provided label", exact: true }).click();
    await preview.getByRole("button", { name: "Open parameter form", exact: true }).click();
    const dialog = preview.getByRole("dialog", { name: "Rename note", exact: true });
    const input = dialog.getByRole("textbox", { name: "Title", exact: true });
    const save = dialog.getByRole("button", { name: custom ? "Enregistrer" : "Save", exact: true });
    await expect(input).toHaveValue("Meeting notes");
    await expect(input).toBeFocused();
    expect(await input.evaluate((element: HTMLInputElement) => [element.selectionStart, element.selectionEnd])).toEqual(
      [0, 13],
    );
    await expect(save).toBeVisible();
    await input.fill("   ");
    await expect(save).toBeDisabled();
    await input.fill("Renamed note");
    if (custom) await save.click();
    else await input.press("Enter");
    await expect(dialog).toBeHidden();
    await expect(preview.getByText("Renamed note", { exact: true })).toBeVisible();
  });
}
