import { expect, type Page } from "@playwright/test";
import { lt } from "semver";
import { openPackagedProject } from "../src/e2e/packaged-project-helpers";

export const openInstalledProject = async (page: Page, project: { id: string; name: string }, version: string) => {
  // Published builds before 0.54 show the active project as a selected tab.
  if (!lt(version, "0.54.0-0")) return openPackagedProject(page, project);

  const picker = page
    .getByRole("dialog")
    .filter({ has: page.getByRole("button", { name: "Create project", exact: true }) });
  const openPicker = page.getByRole("button", { name: /^Open (?:project|\/ create project)$/ });
  await picker.or(openPicker).first().waitFor();
  if (!(await picker.isVisible())) await openPicker.click();
  await picker.getByText(project.name, { exact: true }).click();
  await expect(page.getByRole("tab", { name: project.name, exact: true })).toHaveAttribute("aria-selected", "true");
  const projectPath = `/projects/${project.id}`;
  await expect(page).toHaveURL((url) => url.pathname === projectPath || url.pathname.startsWith(`${projectPath}/`));
  await expect(picker).not.toBeVisible();
};
