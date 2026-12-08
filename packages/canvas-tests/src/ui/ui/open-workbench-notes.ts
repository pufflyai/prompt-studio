import type { Page } from "@playwright/test";
import { openCanvasPreview } from "../preview";

export const workbench = "packages/ui-core/examples/gallery/workbench.canvas.tsx#Workbench";

export const openWorkbenchNotes = async (page: Page) => {
  const frame = await openCanvasPreview(page, workbench);
  await frame.getByRole("treeitem", { name: "Sessions", exact: true }).click();
  await frame
    .getByRole("navigation", { name: "Project navigation" })
    .getByRole("treeitem", { name: "Notes", exact: true })
    .click();
  await frame.getByRole("treeitem", { name: "Release notes", exact: true }).click();
  await frame.getByRole("treeitem", { name: "Release checklist", exact: true }).press("Shift+F10");
  await frame.getByRole("menuitem", { name: "Open as Main tab", exact: true }).click();
  await frame.getByRole("tab", { name: "Release notes", exact: true }).click();
  return frame;
};
