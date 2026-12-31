import { expect, test } from "@playwright/test";
import { applyUpdate, Doc } from "yjs";
import { folderProjectInput } from "../helpers/folder-project";
import { createPlannerTicket } from "../helpers/planner-api";
import { nativePublicTextEditor } from "../helpers/verify-public-text-editor";
import { uiOrigin } from "../ui-server";
import { openTicketInMain } from "./helpers/open-ticket-in-main";

const png =
  "iVBORw0KGgoAAAANSUhEUgAAAAwAAAAICAIAAABChommAAAANklEQVR4nGN49OIDQcQAZ1k3fUOWQOaiK4LLIXMZ0PhwEqciZDlkBgOyNJocHDGg8bEiohQBALyizkc72HIbAAAAAElFTkSuQmCC";
const pngBytes = Buffer.from(png, "base64");
// One directory entry pointing to the PNG at offset 22 in the ICO container.
const icoHeader = Buffer.from("0000010001000c080000010020000000000016000000", "hex");
icoHeader.writeUInt32LE(pngBytes.length, 14);
const ico = Buffer.concat([icoHeader, pngBytes]).toString("base64");

for (const kind of ["note", "ticket"] as const) {
  test(`picks and drops inline images in a ${kind} and shows them after reload`, async ({ page, request }) => {
    const created = await request.post(`${uiOrigin}/v1/projects`, {
      data: folderProjectInput({ name: `Images in a ${kind}` }),
    });
    expect(created.ok()).toBe(true);
    const { id: projectId } = await created.json();

    let imagesVerified = false;
    try {
      await page.addInitScript(() => localStorage.setItem("onboarding-complete", "true"));
      if (kind === "note") {
        await page.goto(`/projects/${projectId}/extensions/pstdio.notes/notes`);
        const sidebar = page.locator('[data-workbench-region="sidenav"]');
        await sidebar.getByRole("option", { name: "Notes", exact: true }).click();
        await sidebar.getByRole("button", { name: "New note", exact: true }).click();
      } else {
        const ticket = await createPlannerTicket(request, uiOrigin, projectId, { content: "# Image ticket" });
        await page.goto(`/projects/${projectId}/extensions/pstdio.planner/tickets`);
        const card = page.getByTestId("renderer-card").filter({ hasText: ticket.title }).first();
        await openTicketInMain(page, card.getByText(ticket.title, { exact: true }));
      }

      const editor = nativePublicTextEditor(page);
      await expect(editor).toHaveAttribute("contenteditable", "true");
      await editor.fill("Illustrations");
      await editor.press("End");
      await editor.press("Enter");
      await page.keyboard.type("/image");
      const imageOption = page.getByRole("option", { name: "Image", exact: true });
      await expect(imageOption).toBeVisible();
      const opened = page.waitForEvent("filechooser", { timeout: 5000 });
      if (kind === "note") await imageOption.click();
      else await page.keyboard.press("Enter");
      const picker = await opened;
      const isImageRead = (url: URL) => url.pathname.includes("/files/") && url.pathname.endsWith("/content");
      if (kind === "note") await page.route(isImageRead, (route) => route.fulfill({ status: 503 }));
      await picker.setFiles({ name: "picked.png", mimeType: "image/png", buffer: Buffer.from(png, "base64") });

      const picked = editor.getByRole("img", { name: "picked.png", exact: true });
      if (kind === "note") {
        const retry = editor.getByRole("button", { name: "Retry loading picked.png" });
        await retry.focus();
        await expect(retry).toBeFocused();
        const failedAgain = page.waitForResponse((response) => isImageRead(new URL(response.url())));
        await page.keyboard.press("Enter");
        expect((await failedAgain).status()).toBe(503);
        await expect(retry).toBeEnabled();
        await expect(retry).toBeFocused();
        await page.unroute(isImageRead);
        await page.keyboard.press("Space");
      }
      await expect(picked).toBeVisible();
      const target = editor.locator("p").last();
      const bounds = (await target.boundingBox())!;
      const droppedImage =
        kind === "ticket"
          ? { name: "dropped.ico", mimeType: "image/vnd.microsoft.icon", encoded: ico }
          : { name: "dropped.png", mimeType: "image/png", encoded: png };
      const data = await page.evaluateHandle(({ encoded, name, mimeType }) => {
        const transfer = new DataTransfer();
        transfer.items.add(
          new File([Uint8Array.from(atob(encoded), (byte) => byte.charCodeAt(0))], name, {
            type: mimeType,
          }),
        );
        return transfer;
      }, droppedImage);
      await target.dispatchEvent("dragover", { dataTransfer: data, clientX: bounds.x + 2, clientY: bounds.y + 2 });
      const committed = page.waitForResponse(async (response) => {
        if (!response.url().endsWith("/text-editing/request") || !response.ok()) return false;
        if (response.request().postDataJSON().request.operation !== "submit") return false;
        const outcome = await response.json();
        if (!outcome.ok) return false;
        const saved = new Doc();
        try {
          applyUpdate(saved, Buffer.from(outcome.value.state, "base64"));
          const markdown = saved.getText("content").toString();
          return markdown.includes("![picked.png]") && markdown.includes(`![${droppedImage.name}]`);
        } finally {
          saved.destroy();
        }
      });
      await target.dispatchEvent("drop", { dataTransfer: data, clientX: bounds.x + 2, clientY: bounds.y + 2 });
      await data.dispose();
      const dropped = editor.getByRole("img", { name: droppedImage.name, exact: true });
      await expect(dropped).toBeVisible();
      await expect(editor).toContainText("Illustrations");
      await committed;
      await page.reload();
      for (const image of [picked, dropped]) {
        await expect(image).toBeVisible();
        await expect.poll(() => image.evaluate((node: HTMLImageElement) => node.naturalWidth)).toBe(12);
      }
      imagesVerified = true;
    } finally {
      await request.delete(`${uiOrigin}/v1/projects/${projectId}`).catch((error) => {
        if (!imagesVerified) throw error;
        throw new Error(`Deleting the verified image project: ${error.message}`, { cause: error });
      });
    }
  });
}
