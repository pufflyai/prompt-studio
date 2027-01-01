import { installProjectFixture } from "../scripts/fixture-test";
import { expect, test } from "../scripts/session-test";
import { uiOrigin } from "../ui-server";
import { createResourceActionsProject, prepareResourceActionsDashboard } from "./helpers/resource-actions";

test("a saved agent profile can be edited in Settings and survives reopening the panel", async ({ page, request }) => {
  const project = await createResourceActionsProject(request);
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
  await add.getByRole("textbox", { name: "Name" }).fill("Light review");
  await add.getByRole("button", { name: "Add profile" }).click();
  const saved = page.getByRole("region", { name: "Light review" });
  await expect(saved).toContainText("fake");
  await saved.getByRole("button", { name: "Edit profile" }).click();
  const edit = page.getByRole("dialog", { name: "Edit profile" });
  await edit.getByRole("textbox", { name: "Name" }).fill("Quick review");
  await edit.getByRole("button", { name: "Save changes" }).click();
  const renamed = page.getByRole("region", { name: "Quick review" });
  await expect(renamed).toBeVisible();
  await page.getByRole("button", { name: "Close Agent profiles", exact: true }).click();
  await expect(renamed).toBeHidden();
  await open();
  await expect(renamed).toContainText("fake");
  await expect(saved).toHaveCount(0);
});
