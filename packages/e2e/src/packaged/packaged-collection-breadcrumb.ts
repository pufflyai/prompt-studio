import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, type Page } from "@playwright/test";
import { serializePageUrl } from "@pstdio/sdk/extensions";
import { workspacePages } from "../helpers/installed-workspaces";
import { navigatePackagedPage } from "./packaged-page-navigation";
import { createPackagedSessionWorkspace } from "./packaged-session-workspace";

export const verifyPackagedCollectionBreadcrumb = async (
  page: Page,
  baseUrl: string,
  projectId: string,
  projectFolder: string,
  headers: Record<string, string>,
) => {
  const title = "Packaged collection breadcrumb";
  const fileName = "breadcrumb.html";
  const path = join(projectFolder, fileName);
  writeFileSync(path, `<html><head><title>${title}</title></head><body>Artifact preview</body></html>`);
  const response = await fetch(
    `${baseUrl}/v1/projects/${projectId}/extensions/commands/pstdio.artifacts.command.publish/execute`,
    {
      method: "POST",
      headers: { ...headers, "content-type": "application/json" },
      body: JSON.stringify({ source: "api", params: { file_path: fileName } }),
    },
  );
  expect(response.status).toBe(200);
  const result = await response.json();
  expect(result, JSON.stringify(result)).toMatchObject({ outcome: { status: "success" } });
  await page.goto(`${baseUrl}/projects/${projectId}/extensions/pstdio.artifacts/artifacts`);
  const libraryUrl = page.url();
  await page.frameLocator('iframe[title="Pages"]:visible').last().getByText(title, { exact: true }).click();
  const breadcrumbs = page.getByRole("navigation", { name: "breadcrumb", exact: true });
  await expect(breadcrumbs.getByText("Pages", { exact: true })).toBeVisible();
  await expect(breadcrumbs.getByText(title, { exact: true })).toBeVisible();
  expect(new URL(page.url()).pathname).toBe(`${new URL(libraryUrl).pathname}/view`);
  const moved = page
    .locator('[data-workbench-panel-header="secondary"]')
    .getByRole("tab", { name: title, exact: true });
  await expect(page.locator('[data-workbench-tab-tray="main"]')).toHaveCount(0);
  const detailUrl = page.url();
  const pageHeader = page.locator('[data-workbench-panel-header="main"]');
  const move = async () => {
    await pageHeader.press("Shift+F10");
    await page.getByRole("menuitem", { name: "Move to Bottom", exact: true }).click();
    await expect(moved).toBeVisible();
  };
  await move();
  await page.reload();
  await expect(moved).toBeVisible();
  await navigatePackagedPage(page, detailUrl);
  await expect(breadcrumbs.getByText(title, { exact: true })).toBeVisible();
  await expect(moved).toHaveCount(0);
  const projectReturnUrl = page.url();
  const sidenav = page.locator('[data-workbench-region="sidenav"]');
  const home = await sidenav.getByRole("option", { name: "Home", exact: true }).boundingBox();
  const sessionsEntry = await sidenav.getByRole("option", { name: "Sessions", exact: true }).boundingBox();
  expect(home!.y + home!.height).toBeLessThanOrEqual(sessionsEntry!.y);
  const searchBefore = await sidenav.getByRole("option", { name: "Search", exact: true }).elementHandle();
  // A workspace owns a navigation level. The project Sessions widget leaves the level unchanged.
  const workspace = await createPackagedSessionWorkspace(baseUrl, projectId, headers);
  const workspaceUrl = serializePageUrl({
    projectId,
    page: { id: "workspace", ref: workspacePages.workspace, path: "workspace" },
    resource: { type: "workspace", id: workspace.id, extensionId: "pstdio", projectId },
  });
  await navigatePackagedPage(page, new URL(workspaceUrl, baseUrl).href);
  await expect(breadcrumbs).toContainText(workspace.workspace_shorthand);
  const levelUrl = page.url();
  expect(await searchBefore!.evaluate((row) => row.isConnected)).toBe(true);
  const modeReturn = sidenav.getByRole("button", { name: "Back to project", exact: true });
  await expect(modeReturn).toBeVisible();
  expect(await modeReturn.evaluate((button) => button.closest('[draggable="true"]'))).toBeNull();
  expect(
    await modeReturn.evaluate((button) => {
      const navigation = button.closest("section");
      return navigation?.querySelector('[data-scope="scroll-area"][data-part="viewport"]')?.contains(button);
    }),
  ).toBe(false);
  const search = await sidenav.getByRole("option", { name: "Search", exact: true }).boundingBox();
  const back = await modeReturn.boundingBox();
  expect(back!.y).toBeGreaterThanOrEqual(search!.y + search!.height);
  const returningRows = page.evaluate(
    () =>
      new Promise<Array<{ home: number | null; sessions: number | null }>>((resolve) => {
        const frames: Array<{ home: number | null; sessions: number | null }> = [];
        const sample = () => {
          const nav = document.querySelector('[data-workbench-region="sidenav"]')!;
          const leaving = [...nav.querySelectorAll('[role="button"]')].some(
            (row) => row.textContent?.trim() === "Back to project",
          );
          if (!leaving) {
            const rows = [...nav.querySelectorAll('[role="option"]')];
            const top = (label: string) =>
              rows.find((row) => row.textContent?.trim() === label)?.getBoundingClientRect().top ?? null;
            frames.push({ home: top("Home"), sessions: top("Sessions") });
          }
          if (frames.length === 12) resolve(frames);
          else requestAnimationFrame(sample);
        };
        requestAnimationFrame(sample);
      }),
  );
  await modeReturn.click();
  for (const frame of await returningRows) expect(frame).toEqual({ home: home!.y, sessions: sessionsEntry!.y });
  await expect(page).toHaveURL(levelUrl);
  await expect(modeReturn).toHaveCount(0);
  await page.goBack();
  await expect(page).toHaveURL(projectReturnUrl);
  await expect(breadcrumbs.getByText(title, { exact: true })).toBeVisible();
  await page.reload();
  await expect(breadcrumbs.getByText(title, { exact: true })).toBeVisible();
  await breadcrumbs.getByText("Pages", { exact: true }).click();
  await expect(page).toHaveURL(libraryUrl);
  await expect(
    page.frameLocator('iframe[title="Pages"]:visible').last().getByText(title, { exact: true }),
  ).toBeVisible();
};
