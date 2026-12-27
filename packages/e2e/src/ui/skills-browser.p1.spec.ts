import { cpSync } from "node:fs";
import { basename, join } from "node:path";
import { collectPages } from "@pstdio/sdk/client";
import { e2eExtension } from "../default-extensions";
import { folderProjectInput } from "../helpers/folder-project";
import { expect, test } from "../scripts/session-test";

test("opens an installed skill browser with native menus and preserves files across panel changes", async ({
  page,
  request,
}) => {
  // Critical: choosing a skill and closing details must keep instructions and supporting files accessible.
  const input = folderProjectInput({ name: "Skill browser" });
  // Prepared fixtures carry source only in CI. Exercise a real install so this optional
  // extension gets its public dependencies without borrowing a default's node_modules.
  cpSync(e2eExtension("pstdio-skill-browser").source, join(input.initial_workspace.params.path, "skill-browser"), {
    recursive: true,
    filter: (path) => basename(path) !== "node_modules",
  });
  const created = await request.post("/v1/projects", { data: input });
  expect(created.status()).toBe(201);
  const project = (await created.json()) as { id: string };
  const installed = await request.post(`/v1/projects/${project.id}/extensions/install`, {
    data: { source: { kind: "project-folder", path: "skill-browser" } },
  });
  expect(installed.ok(), await installed.text()).toBe(true);
  const skills = await collectPages<{ name: string; title: string }>(async ({ cursor }) => {
    const listed = await request.get(`/v1/projects/${project.id}/skills/query`, { params: cursor ? { cursor } : {} });
    expect(listed.ok()).toBe(true);
    return listed.json();
  });
  // The browser selects by name, while the query pages by stable ID.
  skills.sort((a, b) => a.name.localeCompare(b.name));
  const first = skills[0]!;
  const skill = skills.find((item) => item.name === "create-pstdio-extension")!;
  expect(skill).toBeTruthy();
  await page.goto(`/projects/${project.id}`);
  await expect(page.getByRole("option", { name: "Skills", exact: true })).toBeVisible();
  await expect(page.getByRole("option", { name: "Settings", exact: true })).toBeVisible();
  const footer = page.getByRole("listbox").last();
  const labels = await footer.getByRole("option").allTextContents();
  expect(labels.indexOf("Skills")).toBeLessThan(labels.indexOf("Settings"));
  const previousUrl = page.url();
  const openSkills = page.getByRole("option", { name: "Skills", exact: true });
  const document = page.getByRole("region", { name: "Main", exact: true });
  const skillRow = (title: string) => document.getByRole("option", { name: title, exact: true });
  await openSkills.click();
  await expect(document.getByText("Prompt Studio Skills", { exact: true })).toBeVisible();
  const listUrl = page.url();
  await skillRow(first.title).click();
  await expect(page).toHaveURL(/extensions\/pstdio.pstdio-skill-browser\/skill\?/);
  const menu = page.getByRole("group", { name: "Skill details", exact: true });
  const menuContent = menu.frameLocator("iframe");
  const details = page.getByRole("button", { name: "Skill details", exact: true });
  await details.click();
  await expect(menuContent.getByText(first.name, { exact: true })).toBeVisible();
  // Back returns to the list, then leaves Skills.
  const initialSkillUrl = page.url();
  const back = page.getByRole("button", { name: "Navigate back", exact: true });
  const forward = page.getByRole("button", { name: "Navigate forward", exact: true });
  await back.click();
  await expect(page).toHaveURL(listUrl);
  await back.click();
  await expect(page).toHaveURL(previousUrl);
  await forward.click();
  await expect(page).toHaveURL(listUrl);
  await forward.click();
  await expect(page).toHaveURL(initialSkillUrl);
  await expect(menuContent.getByText(first.name, { exact: true })).toBeVisible();
  await openSkills.click();
  await skillRow(skill.title).click();
  // The next skill starts with the panel that was open.
  await expect(menuContent.getByText(skill.name, { exact: true })).toBeVisible();
  await menuContent.getByText("references", { exact: true }).click();
  await menuContent.getByText("pages.md", { exact: true }).click();
  await expect(document).toContainText("Pages and panels");
  await expect(document.getByLabel("File path references/pages.md", { exact: true })).toBeVisible();
  const supportingFileUrl = page.url();
  await openSkills.click();
  await expect(skillRow(first.title)).toBeVisible();
  await back.click();
  await expect(page).toHaveURL(supportingFileUrl);
  await expect(document).toContainText("Pages and panels");
  await expect(menuContent.getByText("pages.md", { exact: true })).toBeVisible();
  await details.click();
  await expect(menu).toBeHidden();
  await details.click();
  await expect(menu).toBeVisible();
  const divider = page.getByRole("separator", { name: "Resize Skill details", exact: true });
  const original = Number(await divider.getAttribute("aria-valuenow"));
  await divider.focus();
  await divider.press("ArrowLeft");
  await expect.poll(async () => Number(await divider.getAttribute("aria-valuenow"))).toBeGreaterThan(original);
  await divider.press("Home");
  await expect(menu).toBeHidden();
  await expect(document).toContainText("Pages and panels");
  await details.click();
  await expect(menu).toBeVisible();
  await expect(document).toContainText("Pages and panels");
  await menuContent.getByRole("button", { name: "Info", exact: true }).click();
  await expect(menuContent.getByText(skill.name, { exact: true })).toBeHidden();
  await expect(menuContent.getByText("pages.md", { exact: true })).toBeVisible();
  await page.reload();
  await expect(document).toContainText("Pages and panels");
  await expect(menuContent.getByText("pages.md", { exact: true })).toBeVisible();
  await page.getByRole("option", { name: "Settings", exact: true }).click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await expect(page.getByRole("dialog").getByText("Runtime", { exact: true }).last()).toBeVisible();
});
