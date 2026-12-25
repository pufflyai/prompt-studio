import { test } from "bun:test";
import { join } from "node:path";
import { expect as browserExpect } from "@playwright/test";
import { waitForCloud, withCloudProject } from "./packaged-cloud-project.fixture";
import { observePackagedNotes } from "./packaged-notes-evidence";
import { setupPackagedSmokeTests } from "./packaged-smoke-setup";
import { PACKAGED_TEST_TIMEOUT } from "./packaged-test-timeout";

setupPackagedSmokeTests();
// Critical: a remote ready workspace must not prevent local folder setup or cold Notes creation.
test(
  "a device with no projects signs in through Settings, opens the original Cloud project, and syncs Notes both ways",
  async () => {
    await withCloudProject("notes", async ({ b, project, page, sourceFolder, phase }) => {
      const finishEvidence = await observePackagedNotes(page);
      let failed = true;
      try {
        // The dashboard selects the sole recovered project and offers a local folder.
        const chosenFolder = `${sourceFolder}-device-b`;
        const field = page.getByRole("textbox", { name: "Project folder", exact: true });
        await browserExpect(field).toBeVisible();
        await field.fill(chosenFolder);
        // The published Notes copy can still be syncing after the first catalog read.
        // Confirm readiness at Open and distinguish a lost folder request from a failed attachment.
        await waitForCloud(async () => (await b.account.projectSyncStatus(project.id)).offlineReady);
        await browserExpect(field).toHaveValue(chosenFolder);
        const open = page.getByRole("dialog").filter({ has: field }).getByRole("button", { name: "Open", exact: true });
        // HTTP 202 only admits the download. Device B must also attach its local folder.
        // Leave the rest of the test time for editing, reloading and syncing both copies.
        const folderTimeout = 30_000;
        const deadline = Date.now() + folderTimeout;
        const [accepted] = await Promise.all([
          page.waitForResponse(
            (res) =>
              res.request().method() === "POST" &&
              new URL(res.url()).pathname.endsWith(`/account/projects/${project.id}/download`),
            { timeout: folderTimeout },
          ),
          open.click(),
        ]);
        browserExpect(accepted.request().postDataJSON()).toEqual({ folder: chosenFolder });
        browserExpect(accepted.status()).toBe(202);
        phase("device B folder accepted");
        await browserExpect
          .poll(async () => (await b.projects.folder(project.id)).path, { timeout: Math.max(1, deadline - Date.now()) })
          .toBe(chosenFolder);
        phase("project folder opened; Notes navigation");
        const installed = (await b.extensions.listProject(project.id)).extensions;
        browserExpect(installed.some(({ extensionId }) => extensionId === "pstdio.cloud")).toBe(false);
        const sidebar = page.locator('[data-workbench-region="sidenav"]');
        await sidebar.getByRole("option", { name: "Notes", exact: true }).click();
        await browserExpect(sidebar.getByRole("option", { name: "From device A", exact: true })).toBeVisible();
        await sidebar.getByRole("button", { name: "New note", exact: true }).click();
        phase("new note selected; await editor");
        const editor = page
          .getByRole("region", { name: "Main", exact: true })
          .getByRole("textbox", { name: "", exact: true });
        await browserExpect(editor).toBeVisible();
        phase("editor visible; fill note");
        await editor.fill("Created on device B");
        phase("editor filled; await sidebar title");
        // Allow the cold editor to submit its first change and refresh the sidebar over the live stream.
        await browserExpect
          .poll(() => sidebar.getByRole("option", { name: "Created on device B", exact: true }).isVisible(), {
            intervals: [50],
            timeout: 15_000,
          })
          .toBe(true);
        phase("note authored; reload");
        await page.reload();
        await browserExpect(editor).toContainText("Created on device B");
        await waitForCloud(async () => {
          const files = new Bun.Glob("*/content.md").scan({
            cwd: join(sourceFolder, ".pstdio/extension-storage/pstdio.notes/documents"),
          });
          for await (const file of files)
            if (
              (
                await Bun.file(join(sourceFolder, ".pstdio/extension-storage/pstdio.notes/documents", file)).text()
              ).includes("Created on device B")
            )
              return true;
          return false;
        });
        const status = page.locator("footer").getByRole("button", { name: "Cloud sync", exact: true });
        await browserExpect(status).toHaveText("Synced");
        phase("B synced to A; both notes are available under the original project ID");
        await status.click();
        const widget = page.getByRole("dialog", { name: "Cloud sync", exact: true });
        await browserExpect(widget.getByText("Synced", { exact: true }).filter({ visible: true })).toBeVisible();
        const settings = widget.getByRole("button", { name: "Cloud settings", exact: true });
        await browserExpect(settings).toBeVisible();
        await widget.getByRole("button", { name: "Sync activity", exact: true }).click();
        // The Records relay groups all project tools, including Notes, in one stream.
        await browserExpect(widget.getByText("Project Records", { exact: true })).toBeVisible();
        const privateActivity = widget.getByText("Private Records", { exact: true });
        await browserExpect(privateActivity).toBeVisible();
        await browserExpect(widget.getByText("Synced", { exact: true }).filter({ visible: true })).toHaveCount(3);
        await page.mouse.move(0, 0);
        await page.screenshot({
          path: join(import.meta.dir, "../../test-results/cloud-notes-onboarding.png"),
          animations: "disabled",
        });
        const viewport = page.viewportSize()!;
        await page.setViewportSize({ width: 980, height: 420 });
        await privateActivity.scrollIntoViewIfNeeded();
        await browserExpect(privateActivity).toBeInViewport();
        await page.setViewportSize(viewport);
        await settings.click();
        await browserExpect(page.getByRole("dialog", { name: "Cloud settings", exact: true })).toBeVisible();
        failed = false;
      } finally {
        const folder = failed
          ? await b.projects.folder(project.id).then(
              (value) => value.path,
              (error) => {
                console.warn("Cloud Notes fixture path could not be read", error);
                return undefined;
              },
            )
          : undefined;
        await finishEvidence(folder ?? undefined, failed);
      }
    });
  },
  Math.max(PACKAGED_TEST_TIMEOUT, 60_000),
);
