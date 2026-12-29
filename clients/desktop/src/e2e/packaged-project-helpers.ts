import { mkdirSync, mkdtempSync } from "node:fs";
import { join } from "node:path";
import { expect, type Page } from "@playwright/test";
import type { PackagedApp } from "./packaged-app-helpers";

export const projectButton = (page: Page, name: string) =>
  page.locator("[data-window-title-bar]").getByRole("button", { name, exact: true });

export const openPackagedProject = async (page: Page, project: { id: string; name: string }) => {
  const { id, name } = project;
  const picker = page
    .getByRole("dialog")
    .filter({ has: page.getByRole("button", { name: "Create project", exact: true }) });
  const openPicker = page.getByRole("button", { name: "Switch project", exact: true });
  await picker.or(openPicker).first().waitFor();
  if (!(await picker.isVisible())) await openPicker.click();
  await picker.getByText(name, { exact: true }).click();
  await expect(projectButton(page, name)).toBeVisible();
  // Project selection precedes project boot, which restores the page and its overlays.
  const projectPath = `/projects/${id}`;
  await expect(page).toHaveURL((url) => url.pathname === projectPath || url.pathname.startsWith(`${projectPath}/`));
  await expect(picker).not.toBeVisible();
};

export const createPackagedProject = async (app: Pick<PackagedApp, "page" | "home">, name: string) => {
  const path = join(mkdtempSync(join(app.home, "project-")), name);
  mkdirSync(path);
  const result = await app.page.evaluate(async (projectPath) => {
    const response = await fetch("/v1/projects", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${localStorage.getItem("pstdio.browserSession")}`,
      },
      body: JSON.stringify({ initial_workspace: { provider_id: "pstdio.root", params: { path: projectPath } } }),
    });
    return {
      status: response.status,
      project: (await response.json()) as { id: string; name: string; extension_warnings?: unknown[] },
    };
  }, path);
  expect(result.status).toBe(201);
  expect(result.project.name).toBe(name);
  expect(result.project.extension_warnings ?? []).toEqual([]);
  return result.project;
};
