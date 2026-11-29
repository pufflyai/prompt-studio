import { expect, type Page } from "@playwright/test";
import { lt } from "semver";

const sessionsComposePath = (projectId: string) =>
  `/projects/${projectId}/extensions/pstdio.session-browser/conversations/compose`;

// Installed harnesses can replace the empty-state title with account setup.
const expectSessionLog = (page: Page) => expect(page.getByLabel("Main").getByRole("log")).toBeVisible();

export const verifyRestoredSessions = async (page: Page, projectId: string) => {
  await expect(page).toHaveURL((url) => url.pathname === sessionsComposePath(projectId));
  await expectSessionLog(page);
};

export const openInstalledSessions = async (page: Page, projectId: string, version: string) => {
  if (lt(version, "0.47.0-0")) {
    await page.getByRole("option", { name: "Sessions", exact: true }).click();
    await expectSessionLog(page);
    return;
  }
  // The Sessions sidebar entry can leave Main on Home. Open the compose page
  // explicitly so the upgrade starts with a known page to restore.
  const path = sessionsComposePath(projectId);
  await page.goto(new URL(path, page.url()).href);
  await verifyRestoredSessions(page, projectId);
};
