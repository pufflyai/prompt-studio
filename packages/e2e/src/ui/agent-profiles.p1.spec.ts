import { installProjectFixture } from "../scripts/fixture-test";
import { expect, test } from "../scripts/session-test";
import { uiOrigin } from "../ui-server";
import { createResourceActionsProject, prepareResourceActionsDashboard } from "./helpers/resource-actions";

test("a saved agent profile can be edited in Settings and survives reopening the panel", async ({ page, request }) => {
  const project = await createResourceActionsProject(request);
  // Profiles are shared by all projects on the device, including repeated test runs.
  const suffix = project.id.slice(-8);
  const originalName = `Light review ${suffix}`;
  const renamedProfile = `Quick review ${suffix}`;
  await installProjectFixture(request, "agentProfiles", project.id, uiOrigin);
  await prepareResourceActionsDashboard(page, project.id);
  await page.goto(`/projects/${project.id}/sessions`);
  const open = async () => {
    await page.getByRole("option", { name: "Settings", exact: true }).click();
    await page.getByRole("option", { name: "Agent profiles", exact: true }).click();
  };
  await open();
  await page.getByRole("button", { name: "Add profile", exact: true }).click();
  const add = page.getByRole("dialog", { name: "Add profile" });
  await add.getByRole("textbox", { name: "Name" }).fill(originalName);
  await add.getByRole("button", { name: "Pick color and icon" }).click();
  await page.getByRole("button", { name: "orange", exact: true }).click();
  await page.getByRole("button", { name: "zap", exact: true }).click();
  await page.keyboard.press("Escape");
  await add.getByRole("textbox", { name: "Additional instructions" }).fill("Be concise.");
  await add.getByRole("button", { name: "Add profile" }).click();
  const saved = page.getByRole("region", { name: originalName });
  await expect(saved).toContainText("fake");
  await saved.getByRole("button", { name: "Edit profile" }).click();
  const edit = page.getByRole("dialog", { name: "Edit profile" });
  await expect(edit.getByRole("textbox", { name: "Additional instructions" })).toHaveValue("Be concise.");
  await edit.getByRole("button", { name: "Pick color and icon" }).click();
  for (const name of ["orange", "zap"])
    await expect(page.getByRole("button", { name, exact: true })).toHaveAttribute("aria-pressed", "true");
  await page.keyboard.press("Escape");
  await edit.getByRole("textbox", { name: "Name" }).fill(renamedProfile);
  await edit.getByRole("button", { name: "Save changes" }).click();
  const renamed = page.getByRole("region", { name: renamedProfile });
  await expect(renamed).toBeVisible();
  await page.getByRole("button", { name: "Close Agent profiles", exact: true }).click();
  await expect(renamed).toBeHidden();
  await open();
  await expect(renamed).toContainText("fake");
  await expect(saved).toHaveCount(0);
  await page.getByRole("option", { name: "Runtime", exact: true }).click();
  const defaults = page.getByTestId("project-defaults-card");
  await defaults.getByRole("button").first().click();
  await page.getByRole("menuitem", { name: "Profiles", exact: true }).click();
  // Opening the menu refreshes the catalog. Its cached rows are disabled until that read settles.
  const preset = page.getByRole("menuitem", { name: renamedProfile, exact: true });
  await expect(preset).toBeEnabled();
  const applied = page.waitForResponse(
    (response) => response.request().method() === "PATCH" && response.url().endsWith(`/projects/${project.id}`),
  );
  await preset.click();
  const response = await applied;
  expect(response.status()).toBe(200);
  expect(response.request().postDataJSON()).toMatchObject({
    default_agent_id: expect.stringMatching(/fake/),
    default_agent_params: expect.any(Object),
  });
  await expect(preset).toBeHidden();
  await expect(defaults).toContainText(renamedProfile);
  await expect(page.getByTestId("project-run-defaults")).toHaveCount(0);
  await page.getByRole("option", { name: "Agent profiles", exact: true }).click();
  await expect(renamed).toBeVisible();
  await page.getByRole("option", { name: "Runtime", exact: true }).click();
  await expect(defaults).toContainText(renamedProfile);
});
