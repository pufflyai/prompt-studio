import { expect, test } from "@playwright/test";
import { openCanvasPreview } from "../preview";

const frame =
  "packages/pstdio-dashboard/src/workbench/canvases/react/renderers/chat/native-chat.canvas.tsx#PendingSend";

for (const outcome of ["Accept send", "Reject send"] as const) {
  test(`the composer keeps the next draft while a send waits to settle (${outcome})`, async ({ page }) => {
    const preview = await openCanvasPreview(page, frame);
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
