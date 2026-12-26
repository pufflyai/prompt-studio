import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { folderProjectInput } from "../helpers/folder-project";
import { inlineActions, openViewActions, viewAction } from "../helpers/view-actions";
import { type APIRequestContext, expect, type Page, test } from "../scripts/session-test";
import { prepareResourceActionsDashboard } from "./helpers/resource-actions";

const execute = async (
  request: APIRequestContext,
  projectId: string,
  owner: string,
  command: string,
  params: Record<string, string>,
) => {
  const response = await request.post(
    `/v1/projects/${projectId}/extensions/commands/pstdio.pstdio-${owner}.command.${command}/execute`,
    {
      data: { params, source: "api" },
    },
  );
  expect(response.ok()).toBe(true);
  const result = await response.json();
  expect(result.outcome.status).toBe("success");
  return result.outcome.value;
};
const createProject = async (request: APIRequestContext, root: string) => {
  const response = await request.post("/v1/projects", {
    data: folderProjectInput({ name: "Resource menu parity" }, root),
  });
  expect(response.ok()).toBe(true);
  return (await response.json()) as { id: string };
};
// A menu lists what its resource can do first, before its Panel and Location groups.
const menuValues = (page: Page) =>
  page
    .locator('[role="menu"][data-state="open"]')
    .getByRole("group")
    .first()
    .getByRole("menuitem")
    .evaluateAll((nodes) => nodes.map((node) => ({ id: node.getAttribute("data-value"), label: node.textContent })));

test("Note actions share identity and rename the inactive subject across navigation and breadcrumbs", async ({
  page,
  request,
}) => {
  const root = mkdtempSync(join(tmpdir(), "note-resource-menu-"));
  try {
    const project = await createProject(request, root);
    const a = await execute(request, project.id, "notes", "notes.create", { title: "Keep this note selected" });
    const b = await execute(request, project.id, "notes", "notes.create", { title: "Rename this note" });
    await prepareResourceActionsDashboard(page, project.id);
    await page.goto(`/projects/${project.id}/extensions/pstdio.notes/notes`);
    const nav = page.locator('[data-workbench-region="sidenav"]');
    const firstRow = nav.getByRole("option", { name: a.title, exact: true });
    if (!(await firstRow.isVisible())) await nav.getByRole("option", { name: "Notes", exact: true }).click();
    const secondRow = nav.getByRole("option", { name: b.title, exact: true });
    await secondRow.click();
    await firstRow.click();
    const route = page.url();
    await secondRow.click({ button: "right" });
    const expected = await menuValues(page);
    expect(expected).toHaveLength(2);
    // Notes open as single pages, so the inactive note is renamed from its navigation row.
    await page.getByRole("menuitem", { name: "Rename note", exact: true }).click();
    const title = nav.getByRole("textbox", { name: "Title", exact: true });
    await expect(title).toHaveValue(b.title);
    await expect(title).toBeFocused();
    await title.fill("   ");
    await title.press("Enter");
    await expect(title).toHaveAccessibleDescription("Title is required");
    await expect(title).toBeFocused();
    await title.fill("Renamed while inactive");
    await title.press("Enter");
    const renamed = nav.getByRole("option", { name: "Renamed while inactive", exact: true });
    await expect(renamed).toBeVisible();
    const breadcrumb = page.getByRole("navigation", { name: "breadcrumb" });
    await expect(breadcrumb.getByText(a.title, { exact: true })).toBeVisible();
    await expect(page).toHaveURL(route);
    await renamed.click();
    await expect(breadcrumb.getByText("Renamed while inactive", { exact: true })).toBeVisible();
    await openViewActions(page);
    if (await inlineActions(page).count()) {
      const actual = await inlineActions(page).evaluateAll((items) =>
        items.map((item) => ({ id: item.getAttribute("data-view-action"), label: item.textContent })),
      );
      expect(actual.filter((item) => expected.some((old) => old.id === item.id))).toEqual(expected);
    } else expect(await menuValues(page)).toEqual(expected);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("Artifact actions keep rename defaults and refresh breadcrumb names through owner events", async ({
  page,
  request,
}) => {
  const root = mkdtempSync(join(tmpdir(), "artifact-resource-menu-"));
  try {
    writeFileSync(join(root, "b.html"), "<title>Artifact B</title><p>B</p>");
    const project = await createProject(request, root);
    const b = await execute(request, project.id, "artifacts", "publish", { file_path: "b.html" });
    await prepareResourceActionsDashboard(page, project.id);
    await page.goto(`/projects/${project.id}/extensions/pstdio.artifacts/artifacts`);
    const library = page.frameLocator('iframe[title="Pages"]:visible').last();
    await library.getByRole("button", { name: "Artifact B", exact: true }).click();
    await expect(page).toHaveURL(
      (url) =>
        url.pathname.endsWith("/artifacts/view") && url.searchParams.get("resource")?.includes(b.artifactId) === true,
    );
    const route = page.url();
    await openViewActions(page);
    const commandActions = async () =>
      (await inlineActions(page).count())
        ? inlineActions(page).evaluateAll((items) =>
            items.map((item) => ({ id: item.getAttribute("data-view-action"), label: item.textContent })),
          )
        : (await menuValues(page)).filter(({ id }) => id?.startsWith("pstdio.artifacts.command."));
    const expected = await commandActions();
    expect(expected).toHaveLength(2);
    await viewAction(page, "Rename artifact…").click();
    const name = page.getByRole("textbox", { name: "Artifact name", exact: true });
    await expect(name).toHaveValue("Artifact B");
    await expect(name).toBeFocused();
    expect(await name.evaluate((input: HTMLInputElement) => [input.selectionStart, input.selectionEnd])).toEqual([
      0,
      "Artifact B".length,
    ]);
    await name.fill("   ");
    await expect(page.getByRole("button", { name: "Save", exact: true })).toBeDisabled();
    await name.fill("Artifact B renamed");
    await page.getByRole("button", { name: "Save", exact: true }).click();
    await expect(page.getByRole("navigation", { name: "breadcrumb" })).toContainText("Artifact B renamed");
    await expect(page).toHaveURL(route);
    await openViewActions(page);
    expect(await commandActions()).toEqual(expected);
    await page.keyboard.press("Escape");
    await execute(request, project.id, "artifacts", "rename-resource", {
      artifactId: b.artifactId,
      name: "Owner update",
    });
    await expect(page.getByRole("navigation", { name: "breadcrumb" })).toContainText("Owner update");
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
