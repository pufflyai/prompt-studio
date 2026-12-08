import { expect, test } from "@playwright/test";
import { openCanvasPreview } from "../preview";

const canvas = "packages/pstdio-workbench/src/react/renderers/chat/native-chat.canvas.tsx";

for (const outcome of ["Accept send", "Reject send"] as const) {
  test(`the composer keeps the next draft while a send waits to settle (${outcome})`, async ({ page }) => {
    const preview = await openCanvasPreview(page, `${canvas}#PendingSend`);
    const draft = preview.locator(".ps-chat-composer__input").getByTestId("content-editable");
    const send = preview.getByRole("button", { name: "Send message", exact: true });
    await draft.fill("First message");
    await send.click();
    await expect(send).toBeDisabled();
    await expect(draft).toBeEditable();
    await expect(draft).toBeFocused();
    await expect(draft).toBeEmpty();

    const nextDraft = "About the First message";
    await page.keyboard.type(nextDraft);
    await draft.press("Enter");
    await expect(send).toBeDisabled();
    await expect(draft).toHaveText(nextDraft);

    // Settle the response without moving focus away from the draft.
    await preview.getByRole("button", { name: outcome, exact: true }).evaluate((button: HTMLButtonElement) => {
      button.click();
    });
    await expect(send).toBeEnabled();
    await expect(draft).toHaveText(outcome === "Accept send" ? nextDraft : `First message ${nextDraft}`, {
      useInnerText: true,
    });
    await expect(draft).toBeFocused();
  });
}

for (const filename of ["clipboard.png", "pasted-text.txt"] as const) {
  test(`pasting an attachment keeps the draft focused during upload (${filename})`, async ({ page }) => {
    const preview = await openCanvasPreview(page, `${canvas}#PendingAttachment`);
    const draft = preview.locator(".ps-chat-composer__input").getByTestId("content-editable");
    const send = preview.getByRole("button", { name: "Send message", exact: true });
    await draft.fill("Keep this draft");
    await expect(send).toBeEnabled();
    await draft.evaluate((element, name) => {
      const data = new DataTransfer();
      if (name.endsWith(".png")) data.items.add(new File(["image"], name, { type: "image/png" }));
      else data.setData("text/plain", Array.from({ length: 201 }, () => "line").join("\n"));
      element.dispatchEvent(new ClipboardEvent("paste", { bubbles: true, cancelable: true, clipboardData: data }));
    }, filename);

    await expect(send).toBeDisabled();
    await expect(draft).toBeEditable();
    await expect(draft).toBeFocused();
    await page.keyboard.press("End");
    await page.keyboard.type(" and keep typing");
    await expect(draft).toHaveText("Keep this draft and keep typing");

    await preview.getByRole("button", { name: "Finish upload" }).evaluate((button: HTMLButtonElement) => {
      button.click();
    });
    await expect(preview.getByText(filename, { exact: true })).toBeVisible();
    await expect(send).toBeEnabled();
    await expect(draft).toBeFocused();
  });
}
