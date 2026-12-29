import { expect, type Page } from "@playwright/test";
import { selectMenuAction } from "../helpers/menu-actions";

export const verifyPackagedDocumentState = async (page: Page, origin: string, projectId: string) => {
  const resource = `pst://extension-resource/document/layout?extensionId=test.document&projectId=${projectId}`;
  const url = (document: string, route = "document-layout", section?: string) => {
    const target = new URL(`${origin}/projects/${projectId}/extensions/test.document/${route}`);
    target.searchParams.set("resource", resource);
    target.searchParams.set("document", document);
    if (section) target.searchParams.set("section", JSON.stringify({ anchors: [{ id: section, heading: section }] }));
    return target.href;
  };
  const navigate = (document: string, route = "document-layout", section?: string) =>
    page.evaluate(
      (href) => {
        history.pushState(null, "", href);
        dispatchEvent(new PopStateEvent("popstate"));
      },
      url(document, route, section),
    );
  await page.goto(url("a"));
  const main = page.locator('[data-workbench-panel="main"]');
  const overview = main.getByRole("tab", { name: "Section", exact: true });
  const optional = main.getByRole("tab", { name: "Optional panel", exact: true });
  const section = page.frameLocator('iframe[title="Section"]:visible').getByLabel("Current section", { exact: true });
  await expect(overview).toHaveAttribute("aria-selected", "true");
  await navigate("a", "document-layout", "first");
  await expect(section).toHaveText("first");
  await navigate("a", "document-layout", "second");
  await expect(section).toHaveText("second");
  await optional.click();
  await expect(page).toHaveURL(/[?&]tab=optional/);
  await page.reload();
  await expect(optional).toHaveAttribute("aria-selected", "true");
  await navigate("b");
  await expect(overview).toHaveAttribute("aria-selected", "true");
  await expect(section).toHaveText("Whole document");

  await page.goto(url("a", "document-preview"));
  const preview = main.frameLocator('iframe[title="Optional panel"]:visible').getByLabel("Current section");
  await expect(preview).toBeVisible();
  await page.locator("[data-view-location]:visible").click();
  await selectMenuAction(page, "Move to Side");
  const side = page
    .locator('[data-workbench-panel-header="side"]')
    .getByRole("tab", { name: "Optional panel", exact: true })
    .or(
      page
        .getByRole("dialog", { name: "Side Panel", exact: true })
        .getByRole("tab", { name: "Optional panel", exact: true }),
    );
  await expect(side).toBeVisible();
  await navigate("b", "document-preview");
  await expect(preview).toBeVisible();
  await expect(side).toBeVisible();
  await side.focus();
  await page.keyboard.press("Shift+F10");
  await selectMenuAction(page, "Move to Main");
  await expect(side).toHaveCount(0);
  await expect(page).toHaveURL(url("a", "document-preview"));
  await expect(preview).toBeVisible();
};
