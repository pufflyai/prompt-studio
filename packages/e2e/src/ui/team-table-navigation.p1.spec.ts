import { expect } from "@playwright/test";
import { test } from "./helpers/team-feature";
import { teamSettingsFixture } from "./helpers/team-settings-fixture";

test("team tables keep keyboard navigation, search and project membership writes usable", async ({ page, request }) => {
  const fixture = await teamSettingsFixture(page, request);
  const team = await fixture.open("Teams");
  await expect(team.getByRole("button", { name: "Team options", exact: true })).toBeVisible();
  await team
    .getByRole("columnheader")
    .filter({ hasText: "Member" })
    .getByRole("button", { name: "Column options", exact: true })
    .click();
  await expect(team.getByRole("menuitem", { name: "Filter by this field", exact: true })).toHaveCount(0);
  await expect(team.getByRole("menuitem", { name: "Hide column", exact: true })).toHaveCount(0);
  await team.getByRole("menuitem", { name: "Sort ascending", exact: true }).click();
  await expect(team.getByRole("row").nth(1)).toContainText("Alex Morgan");
  const members = team.getByRole("tab", { name: "Members", exact: true });
  await members.focus();
  await members.press("ArrowRight");
  await expect(team.getByRole("tab", { name: "Projects", exact: true })).toBeFocused();
  await team.getByRole("button", { name: "Search this view", exact: true }).click();
  const search = team.getByRole("textbox", { name: "Search this view", exact: true });
  await search.fill("Team settings");
  await team.getByRole("button", { name: "Manage members for Team settings journey", exact: true }).click();
  const access = team.getByRole("dialog", { name: "Project access: Team settings journey", exact: true });
  const people = access.getByRole("textbox", { name: "Search members…", exact: true });
  await people.fill("RILEY");
  await expect(access.getByRole("option")).toHaveCount(1);
  await people.press("Enter");
  const revoke = team.getByRole("dialog", { name: "Revoke access for Riley Chen", exact: true });
  await revoke.getByRole("button", { name: "Revoke access", exact: true }).click();
  await expect(access.getByRole("option")).toContainText("No access");
  expect(fixture.writes).toEqual([
    {
      op: "setProjectAccess",
      accountId: fixture.team.accountId,
      workbenchId: fixture.projectId,
      userId: "riley",
      granted: false,
    },
  ]);
  await access.getByRole("button", { name: "Done", exact: true }).click();
  await team.getByRole("tab", { name: "Members", exact: true }).click();
  const searchButton = team.getByRole("button", { name: "Search this view", exact: true });
  if (await searchButton.isVisible()) await searchButton.click();
  await team.getByRole("textbox", { name: "Search this view", exact: true }).fill("Riley");
  await expect(team.getByText("Riley Chen", { exact: true })).toBeVisible();
  await expect(team.getByText("Alex Morgan", { exact: true })).toHaveCount(0);
  await team.getByRole("button", { name: "Row actions", exact: true }).click();
  await team.getByRole("menuitem", { name: "Remove from team…", exact: true }).click();
  await team.getByRole("dialog").getByRole("button", { name: "Close", exact: true }).last().click();
  await expect(team.getByText("Riley Chen", { exact: true })).toBeVisible();
});
