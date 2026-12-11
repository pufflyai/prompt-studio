import { expect, test } from "@playwright/test";
import { folderProjectInput } from "../helpers/folder-project";
import { createPlannerTicket } from "../helpers/planner-api";
import { nativePublicTextEditor } from "../helpers/verify-public-text-editor";
import { uiOrigin } from "../ui-server";

const png =
  "iVBORw0KGgoAAAANSUhEUgAAAAwAAAAICAIAAABChommAAAANklEQVR4nGN49OIDQcQAZ1k3fUOWQOaiK4LLIXMZ0PhwEqciZDlkBgOyNJocHDGg8bEiohQBALyizkc72HIbAAAAAElFTkSuQmCC";

for (const kind of ["note", "ticket"] as const) {
  test(`picks and drops inline images in a ${kind} and shows them after reload`, async ({ page, request }) => {
    const created = await request.post(`${uiOrigin}/v1/projects`, {
      data: folderProjectInput({ name: `Images in a ${kind}` }),
    });
    expect(created.ok()).toBe(true);
    const { id: projectId } = await created.json();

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
        await card.getByText(ticket.title, { exact: true }).click();
      }

      const editor = nativePublicTextEditor(page);
      await expect(editor).toHaveAttribute("contenteditable", "true");
      await editor.fill("Illustrations");
      await editor.press("End");
      await editor.press("Enter");
      await page.keyboard.type("/image");
      const imageOption = page.getByRole("option", { name: "Image", exact: true });
      await expect(imageOption).toBeVisible();
      const [picker] = await Promise.all([page.waitForEvent("filechooser", { timeout: 5000 }), imageOption.click()]);
      await picker.setFiles({ name: "picked.png", mimeType: "image/png", buffer: Buffer.from(png, "base64") });

      const picked = editor.getByRole("img", { name: "picked.png", exact: true });
      await expect(picked).toBeVisible();
      const target = editor.locator("p").last();
      const bounds = (await target.boundingBox())!;
      const data = await page.evaluateHandle((encoded) => {
        const transfer = new DataTransfer();
        transfer.items.add(
          new File([Uint8Array.from(atob(encoded), (byte) => byte.charCodeAt(0))], "dropped.png", {
            type: "image/png",
          }),
        );
        return transfer;
      }, png);
      await target.dispatchEvent("dragover", { dataTransfer: data, clientX: bounds.x + 2, clientY: bounds.y + 2 });
      await target.dispatchEvent("drop", { dataTransfer: data, clientX: bounds.x + 2, clientY: bounds.y + 2 });
      await data.dispose();
      const dropped = editor.getByRole("img", { name: "dropped.png", exact: true });
      await expect(dropped).toBeVisible();
      await expect(editor).toContainText("Illustrations");
      // Receiving an image response requires the saved Markdown to have a resolvable file reference.
      await page.reload();
      for (const image of [picked, dropped]) {
        await expect(image).toBeVisible();
        await expect.poll(() => image.evaluate((node: HTMLImageElement) => node.naturalWidth)).toBe(12);
      }
    } finally {
      await request.delete(`${uiOrigin}/v1/projects/${projectId}`);
    }
  });
}
