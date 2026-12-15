import { expect, type FrameLocator, type Page } from "@playwright/test";
import { managedTest, test } from "./helpers/team-feature";
import { teamSettingsFixture } from "./helpers/team-settings-fixture";

const teamAction = async (frame: FrameLocator, name: string) => {
  await frame.getByRole("button", { name: "Team options", exact: true }).click();
  await frame.getByRole("menuitem", { name, exact: true }).click();
};
const projectMember = (frame: FrameLocator, name: string) =>
  frame
    .getByRole("dialog", { name: "Project access: Team settings journey", exact: true })
    .getByRole("option")
    .filter({ hasText: name });

const cloudSurface = (page: Page) => page.getByRole("dialog", { name: "Cloud settings", exact: true });

test("Cloud names the team destination of a local project with Teams turned off", async ({ page, request }) => {
  const fixture = await teamSettingsFixture(page, request, { ownerUnassigned: true });
  const navigation = page.getByRole("region", { name: "Settings navigation" });
  expect((await request.patch("/v1/settings", { data: { teams_enabled: false } })).ok()).toBe(true);
  await expect(navigation.getByRole("option", { name: "Teams", exact: true })).toHaveCount(0);
  await navigation.getByRole("option", { name: "Cloud settings", exact: true }).click();
  const cloud = cloudSurface(page);
  await expect(cloud.getByRole("button", { name: "Sync with Cloud", exact: true })).toBeEnabled();
  await expect(cloud.getByText(`Team settings journey (${fixture.team.name})`, { exact: true })).toBeVisible();
});

test("turning off Teams closes the open administration view and keeps Cloud available", async ({ page, request }) => {
  const fixture = await teamSettingsFixture(page, request);
  await fixture.open("Teams");
  const frame = page.locator('iframe[title="Teams"]');
  await expect(frame).toBeVisible();
  expect((await request.patch("/v1/settings", { data: { teams_enabled: false } })).ok()).toBe(true);
  await expect(frame).toHaveCount(0);
  await page.getByRole("option", { name: "Settings", exact: true }).click();
  const navigation = page.getByRole("region", { name: "Settings navigation" });
  await expect(navigation.getByRole("option", { name: "Cloud settings", exact: true })).toBeVisible();
  const teams = navigation.getByRole("option", { name: "Teams", exact: true });
  await expect(teams).toHaveCount(0);
  expect((await request.patch("/v1/settings", { data: { teams_enabled: true } })).ok()).toBe(true);
  await expect(teams).toBeVisible();
});

test("Team settings creates and selects a team from its header menu", async ({ page, request }) => {
  const fixture = await teamSettingsFixture(page, request, { hasTeam: false });
  const settings = await fixture.open("Teams");
  await teamAction(settings, "Create team…");
  await settings.getByRole("textbox", { name: "Team name", exact: true }).fill("New Team");
  await settings.getByRole("button", { name: "Create", exact: true }).click();
  await expect(settings.getByRole("button", { name: /^Choose team: / })).toHaveText(/New Team/);
  await settings.getByRole("tab", { name: "Projects", exact: true }).click();
  await expect(settings.getByText("No projects", { exact: true })).toBeVisible();
  await expect(settings.getByRole("button", { name: /^Manage members for / })).toHaveCount(0);
});

test("creating another team replaces the selected team's page", async ({ page, request }) => {
  // Critical: the previous team's roster and actions must not stay mounted beside the new team.
  const fixture = await teamSettingsFixture(page, request);
  const settings = await fixture.open("Teams");
  await expect(settings.getByRole("button", { name: `Choose team: ${fixture.team.name}`, exact: true })).toBeVisible();
  await teamAction(settings, "Create team…");
  await settings.getByRole("textbox", { name: "Team name", exact: true }).fill("Second Team");
  await settings.getByRole("button", { name: "Create", exact: true }).click();
  await expect(settings.getByRole("button", { name: "Choose team: Second Team", exact: true })).toBeVisible();
  await expect(settings.getByRole("button", { name: /^Choose team: / })).toHaveCount(1);
  await expect(settings.getByRole("button", { name: "Invite members", exact: true })).toHaveCount(1);
});

test("an owner invites with a desktop code and removes a member from the same Team page", async ({
  page,
  request,
  context,
}) => {
  // Critical: invitation secrets must stay in the dialog and removal requires confirmation.
  const fixture = await teamSettingsFixture(page, request);
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  const settings = await fixture.open("Teams");
  await expect(settings.getByText("Riley Chen", { exact: true })).toBeVisible();
  await expect(settings.getByRole("button", { name: "Remove Alex Morgan", exact: true })).toHaveCount(0);
  await settings.getByRole("button", { name: "Invite members", exact: true }).click();
  const invitation = settings.getByRole("dialog", { name: "Invite member", exact: true });
  await expect(invitation.getByRole("textbox", { name: "Team invite code", exact: true })).toHaveValue("c".repeat(43));
  await expect(invitation.getByRole("textbox", { name: /email|tenant|object/i })).toHaveCount(0);
  await expect(invitation.getByRole("button", { name: "Copy invite code", exact: true })).toBeVisible();
  await invitation.getByRole("button", { name: "Copy invite code", exact: true }).click();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe("c".repeat(43));
  await invitation.getByRole("button", { name: "Done", exact: true }).click();
  await settings
    .getByRole("row")
    .filter({ hasText: "Riley Chen" })
    .getByRole("button", { name: "Row actions", exact: true })
    .click();
  await settings.getByRole("menuitem", { name: "Remove from team…", exact: true }).click();
  const remove = settings.getByRole("dialog", { name: "Remove Riley Chen", exact: true });
  await expect(settings.getByText("Riley Chen", { exact: true })).toBeVisible();
  await remove.getByRole("button", { name: "Remove member", exact: true }).click();
  await expect(settings.getByText("Riley Chen", { exact: true })).toHaveCount(0);
  expect(fixture.writes.map(({ op }) => op)).toEqual(["inviteCode", "removeMember"]);
});

managedTest(
  "managed settings selects a verified source instance and releases its current policy selection",
  async ({ page, request }) => {
    // Critical: the owner writes the current project instance and a selection fence through the public bridge.
    const fixture = await teamSettingsFixture(page, request);
    const settings = await fixture.open("Managed extensions");
    const checkbox = settings.getByRole("checkbox", { name: "Manage Prompt Studio Cloud", exact: true });
    await expect(checkbox).toBeEnabled();
    await checkbox.press("Space");
    await expect(checkbox).toBeChecked();
    expect(fixture.writes[0]).toMatchObject({
      op: "manageExtension",
      accountId: fixture.team.accountId,
      projectId: fixture.projectId,
      expectedSelection: null,
    });
    const installed = await request.get(`/v1/projects/${fixture.projectId}/extensions`);
    expect(installed.ok()).toBe(true);
    const extensions: { extensionId: string; version?: string }[] = (await installed.json()).extensions;
    const version = extensions.find(({ extensionId }) => extensionId === "pstdio.cloud")?.version;
    expect(version).toBeTruthy();
    await settings
      .getByRole("row")
      .filter({ hasText: "Prompt Studio Cloud" })
      .getByRole("button", { name: "Row actions", exact: true })
      .click();
    await expect(
      settings.getByRole("menuitem", { name: `Use version ${version} from this project`, exact: true }),
    ).toBeVisible();
    await settings
      .getByRole("menuitem", { name: `Use version ${version} from this project`, exact: true })
      .press("Escape");
    await checkbox.press("Space");
    await expect(checkbox).not.toBeChecked();
    expect(fixture.writes[1]).toEqual({
      op: "unmanageExtension",
      accountId: fixture.team.accountId,
      extensionId: "pstdio.cloud",
      expectedSelection: "managed-selection",
    });
  },
);

managedTest(
  "members see managed policy read-only and retain project access and ownership handover controls",
  async ({ page, request }) => {
    // Critical: owner-only team policy must not suppress full ordinary project-member capabilities.
    const fixture = await teamSettingsFixture(page, request, {
      role: "member",
      required: true,
      ownership: { id: "ownership-offer", ownerUserId: "alex", recipientUserId: "riley" },
    });
    const managed = await fixture.open("Managed extensions");
    const checkbox = managed.getByRole("checkbox", { name: "Manage Prompt Studio Cloud", exact: true });
    await expect(checkbox).toBeChecked();
    await expect(checkbox).toBeDisabled();
    const team = await fixture.open("Teams");
    await expect(team.getByRole("button", { name: "Invite members", exact: true })).toHaveCount(0);
    await expect(team.getByRole("button", { name: "Remove Alex Morgan", exact: true })).toHaveCount(0);
    const cloud = await fixture.open("Teams");
    await cloud.getByRole("tab", { name: "Projects", exact: true }).click();
    await cloud.getByRole("button", { name: "Manage members for Team settings journey", exact: true }).click();
    await projectMember(cloud, "Alex Morgan").click();
    await cloud
      .getByRole("dialog", { name: /^Revoke access for/ })
      .getByRole("button", { name: "Revoke access", exact: true })
      .click();
    await expect(projectMember(cloud, "Alex Morgan")).toContainText("No access");
    await page
      .getByRole("region", { name: "Settings navigation" })
      .getByRole("option", { name: "Cloud settings", exact: true })
      .click();
    await cloudSurface(page).getByRole("button", { name: "Make local", exact: true }).click();
    const confirmation = page.getByRole("dialog", { name: `Make Team settings journey (${fixture.team.name}) local?` });
    await expect(confirmation).toBeVisible();
    await confirmation.getByText("Close", { exact: true }).click();
    expect(fixture.writes[0]).toEqual({
      op: "setProjectAccess",
      accountId: fixture.team.accountId,
      workbenchId: fixture.projectId,
      userId: "alex",
      granted: false,
    });
    await fixture.open("Teams");
    await teamAction(team, "Team actions");
    await team.getByRole("button", { name: "Accept ownership", exact: true }).click();
    await expect(team.getByRole("button", { name: "Invite members", exact: true })).toBeVisible();
    expect(fixture.writes[1]).toEqual({
      op: "answerOwnership",
      accountId: fixture.team.accountId,
      offerId: "ownership-offer",
      decision: "accept",
    });
  },
);

for (const role of ["owner", "member"] as const) {
  test(`a team ${role} can manage project access while relay is disabled`, async ({ page, request }) => {
    const ownerUnassigned = role === "owner";
    const fixture = await teamSettingsFixture(page, request, { role, ownerUnassigned, teamRelay: false });
    const cloud = await fixture.open("Teams");
    await cloud.getByRole("tab", { name: "Projects", exact: true }).click();
    await cloud.getByRole("button", { name: "Manage members for Team settings journey", exact: true }).click();
    const owner = projectMember(cloud, "Alex Morgan");
    const member = projectMember(cloud, "Riley Chen");
    await expect(owner).toContainText(ownerUnassigned ? "No access" : "Has access");
    await expect(member).toContainText("Has access");
    const otherMember = ownerUnassigned ? member : owner;
    await otherMember.click();
    await cloud
      .getByRole("dialog", { name: /^Revoke access for/ })
      .getByRole("button", { name: "Revoke access", exact: true })
      .click();
    await expect(otherMember).toContainText("No access");
    expect(fixture.writes).toEqual([
      {
        op: "setProjectAccess",
        accountId: fixture.team.accountId,
        workbenchId: fixture.projectId,
        userId: ownerUnassigned ? "riley" : "alex",
        granted: false,
      },
    ]);
  });
}

test("a lost invite acceptance response still selects the joined team", async ({ page, request }) => {
  const fixture = await teamSettingsFixture(page, request, {
    joinWithLostResponse: { accountId: "new-team", name: "New Team", role: "member", features: { relay: true } },
  });
  const settings = await fixture.open("Teams");
  await expect(settings.getByRole("button", { name: "Choose team: Studio Team", exact: true })).toBeVisible();
  await teamAction(settings, "Join team…");
  const dialog = settings.getByRole("dialog", { name: "Join team", exact: true });
  await dialog.getByRole("textbox", { name: "Invite code", exact: true }).fill("a".repeat(43));
  await dialog.getByRole("button", { name: "Check code", exact: true }).click();
  await dialog.getByRole("button", { name: "Join team", exact: true }).click();
  await expect(settings.getByRole("button", { name: "Choose team: New Team", exact: true })).toBeVisible();
  await expect(dialog).toHaveCount(0);
});

test("an already accepted invite can reopen its team after recovery also loses its response", async ({
  page,
  request,
}) => {
  const fixture = await teamSettingsFixture(page, request, {
    joinWithLostResponse: { accountId: "new-team", name: "New Team", role: "member", features: { relay: true } },
    lostJoinResponses: 2,
  });
  const settings = await fixture.open("Teams");
  await teamAction(settings, "Join team…");
  const dialog = settings.getByRole("dialog", { name: "Join team", exact: true });
  await dialog.getByRole("textbox", { name: "Invite code", exact: true }).fill("a".repeat(43));
  await dialog.getByRole("button", { name: "Check code", exact: true }).click();
  await dialog.getByRole("button", { name: "Join team", exact: true }).click();
  await expect(dialog.getByText("You already joined this team.")).toBeVisible();
  await dialog.getByRole("button", { name: "Open team", exact: true }).click();
  await expect(settings.getByRole("button", { name: "Choose team: New Team", exact: true })).toBeVisible();
  await expect(dialog).toHaveCount(0);
});

test("editing an invite code while inspection is pending cannot approve a different team", async ({
  page,
  request,
}) => {
  // Critical: the inspected team and signed-in identity must match the code actually accepted.
  const first = "a".repeat(43);
  const second = "b".repeat(43);
  const delayed = Promise.withResolvers<void>();
  let firstRequested = false;
  const fixture = await teamSettingsFixture(page, request, {
    role: "member",
    hasTeam: false,
    inspect: async (code) => {
      if (code === first) {
        firstRequested = true;
        await delayed.promise;
      }
      return {
        state: "pending",
        teamName: code === first ? "First team" : "Second team",
        signedInEmail: "riley@example.test",
      };
    },
  });
  const settings = await fixture.open("Teams");
  await teamAction(settings, "Join team…");
  const dialog = settings.getByRole("dialog", { name: "Join team", exact: true });
  const code = dialog.getByRole("textbox", { name: "Invite code", exact: true });
  try {
    await code.fill(first);
    await dialog.getByRole("button", { name: "Check code", exact: true }).click();
    await expect.poll(() => firstRequested).toBe(true);
    await code.fill(second);
    delayed.resolve();
    await expect(dialog.getByRole("button", { name: "Check code", exact: true })).toBeEnabled();
    await expect(dialog.getByText("First team", { exact: true })).toHaveCount(0);
    await expect(dialog.getByRole("button", { name: "Join team", exact: true })).toHaveCount(0);
    await dialog.getByRole("button", { name: "Check code", exact: true }).click();
    await expect(dialog.getByText("Second team", { exact: true })).toBeVisible();
    await expect(dialog.getByText("Signed in as riley@example.test", { exact: true })).toBeVisible();
    await dialog.getByRole("button", { name: "Join team", exact: true }).click();
    await expect(dialog).toHaveCount(0);
    expect(fixture.writes).toEqual([{ op: "acceptInviteCode", code: second }]);
    expect(fixture.account.teamProjects).toEqual({});
  } finally {
    delayed.resolve();
  }
});

managedTest("Cloud groups settings and a team's members, extensions and projects", async ({ page, request }) => {
  // Critical: team project access and policy must remain reachable through the consolidated Teams entry.
  const fixture = await teamSettingsFixture(page, request);
  const navigation = page.getByRole("region", { name: "Settings navigation" });
  const settings = navigation.getByRole("option", { name: "Cloud settings", exact: true });
  await expect(settings).toBeVisible();
  const teams = navigation.getByRole("option", { name: "Teams", exact: true });
  await teams.click();
  const team = page.frameLocator('iframe[title="Teams"]');
  await expect(team.getByRole("tab", { name: "Members", exact: true })).toBeVisible();
  await expect(team.getByText("Riley Chen", { exact: true })).toBeVisible();
  await team.getByRole("tab", { name: "Managed Extensions", exact: true }).click();
  await expect(team.getByRole("checkbox", { name: "Manage Prompt Studio Cloud", exact: true })).toBeEnabled();
  await team.getByRole("tab", { name: "Managed Extensions", exact: true }).press("ArrowLeft");
  await expect(team.getByRole("tab", { name: "Projects", exact: true })).toBeFocused();
  await expect(team.getByText("Team settings journey", { exact: true })).toBeVisible();
  await team.getByRole("button", { name: "Manage members for Team settings journey", exact: true }).click();
  const access = projectMember(team, "Riley Chen");
  await expect(access).toContainText("Has access");
  await access.click();
  await team
    .getByRole("dialog", { name: /^Revoke access for/ })
    .getByRole("button", { name: "Revoke access", exact: true })
    .click();
  await expect(access).toContainText("No access");
  expect(fixture.writes[0]).toMatchObject({
    op: "setProjectAccess",
    accountId: fixture.team.accountId,
    workbenchId: fixture.projectId,
    userId: "riley",
    granted: false,
  });
  await team
    .getByRole("dialog", { name: "Project access: Team settings journey", exact: true })
    .getByRole("button", { name: "Done", exact: true })
    .click();
  await settings.click();
  const identity = cloudSurface(page);
  await expect(identity.getByText("Connected to alex@example.test", { exact: true })).toBeVisible();
  await expect(identity.getByRole("button", { name: "Sign out", exact: true })).toBeVisible();
});

test("a membership write completing after switching tabs refreshes the retained invitation list", async ({
  page,
  request,
}) => {
  // Critical: a completed revoke must not remain visible as an active invitation after returning to Members.
  const fixture = await teamSettingsFixture(page, request);
  const team = await fixture.open("Teams");
  await team.getByRole("button", { name: "Invite members", exact: true }).click();
  const dialog = team.getByRole("dialog", { name: "Invite member", exact: true });
  await expect(dialog.getByRole("textbox", { name: "Team invite code", exact: true })).toHaveValue("c".repeat(43));
  await dialog.getByRole("button", { name: "Done", exact: true }).click();
  await teamAction(team, "Team actions");
  const started = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  await page.route("**/v1/account/team-membership/write", async (route) => {
    if (route.request().postDataJSON().request.op === "cancelInvitation") {
      started.resolve();
      await release.promise;
    }
    await route.fallback();
  });
  try {
    const completed = page.waitForResponse(
      (response) =>
        response.url().endsWith("/v1/account/team-membership/write") &&
        response.request().postDataJSON().request.op === "cancelInvitation",
    );
    await team.getByRole("button", { name: "Revoke invite", exact: true }).click();
    await started.promise;
    await team
      .getByRole("dialog", { name: "Team actions", exact: true })
      .getByRole("button", { name: "Done", exact: true })
      .click();
    await team.getByRole("tab", { name: "Projects", exact: true }).click();
    release.resolve();
    await completed;
    await team.getByRole("tab", { name: "Members", exact: true }).click();
    await teamAction(team, "Team actions");
    await expect(team.getByRole("button", { name: "Revoke invite", exact: true })).toHaveCount(0);
  } finally {
    release.resolve();
  }
});

test("Teams loads member data before requesting advanced team administration", async ({ page, request }) => {
  const fixture = await teamSettingsFixture(page, request);
  const reads: string[] = [];
  page.on("request", (request) => {
    if (request.url().endsWith("/v1/account/team-membership/read")) reads.push(request.postDataJSON().request.op);
  });
  const team = await fixture.open("Teams");
  await expect(team.getByText("Riley Chen", { exact: true })).toBeVisible();
  expect(reads).toEqual(["members"]);
  await teamAction(team, "Team actions");
  await expect.poll(() => reads.includes("inviteCodes") && reads.includes("ownershipOffer")).toBe(true);
});

test("ownership offers stay pending until accepted and the owner can cancel", async ({ page, request }) => {
  const fixture = await teamSettingsFixture(page, request);
  const team = await fixture.open("Teams");
  await team
    .getByRole("row")
    .filter({ hasText: "Riley Chen" })
    .getByRole("button", { name: "Row actions", exact: true })
    .click();
  await team.getByRole("menuitem", { name: "Transfer ownership…", exact: true }).click();
  const offer = team.getByRole("dialog", { name: "Transfer ownership to Riley Chen?", exact: true });
  await offer.getByRole("button", { name: "Offer ownership", exact: true }).click();
  await expect(team.getByText("Waiting for Riley Chen to accept ownership.", { exact: true })).toBeVisible();
  await team.getByRole("button", { name: "Cancel ownership offer", exact: true }).click();
  await expect(team.getByText("Waiting for Riley Chen to accept ownership.", { exact: true })).toHaveCount(0);
  expect(fixture.writes).toEqual([
    { op: "offerOwnership", accountId: fixture.team.accountId, recipientUserId: "riley" },
    { op: "answerOwnership", accountId: fixture.team.accountId, offerId: "offered-ownership", decision: "cancel" },
  ]);
  expect(fixture.team.role).toBe("owner");
});

test("leaving a team requires confirmation and clears its selected controls", async ({ page, request }) => {
  const fixture = await teamSettingsFixture(page, request, { role: "member" });
  const team = await fixture.open("Teams");
  await teamAction(team, "Leave team…");
  await team
    .getByRole("dialog", { name: "Leave team", exact: true })
    .getByRole("button", { name: "Close", exact: true })
    .last()
    .click();
  expect(fixture.writes).toEqual([]);
  await teamAction(team, "Leave team…");
  await team
    .getByRole("dialog", { name: "Leave team", exact: true })
    .getByRole("button", { name: "Leave team", exact: true })
    .click();
  await expect(team.getByText("No teams", { exact: true })).toBeVisible();
  expect(fixture.writes).toEqual([{ op: "leave", accountId: fixture.team.accountId }]);
});

test("team administration keeps a failed read's retry inside its dialog", async ({ page, request }) => {
  const fixture = await teamSettingsFixture(page, request);
  let fail = true;
  await page.route("**/v1/account/team-membership/read", (route) => {
    if (route.request().postDataJSON().request.op === "ownershipOffer" && fail) {
      fail = false;
      return route.fulfill({ status: 503, json: { error: "Ownership temporarily unavailable" } });
    }
    return route.fallback();
  });
  const team = await fixture.open("Teams");
  await teamAction(team, "Team actions");
  const dialog = team.getByRole("dialog", { name: "Team actions", exact: true });
  await expect(dialog.getByText("Ownership temporarily unavailable", { exact: false })).toBeVisible();
  await dialog.getByRole("button", { name: "Retry", exact: true }).click();
  await expect(dialog.getByText("Ownership temporarily unavailable", { exact: false })).toHaveCount(0);
  await expect(dialog.getByRole("button", { name: "Offer ownership", exact: true })).toBeVisible();
});

test("Cloud settings follows the Teams flag without losing personal Cloud access", async ({ page, request }) => {
  const fixture = await teamSettingsFixture(page, request);
  const team = await fixture.open("Teams");
  const picker = team.getByRole("button", { name: "Choose team: Studio Team", exact: true });
  await expect(picker).toBeVisible();
  await team.getByRole("tab", { name: "Projects", exact: true }).click();
  await expect(
    team.getByRole("button", { name: "Manage members for Team settings journey", exact: true }),
  ).toBeVisible();
  const navigation = page.getByRole("region", { name: "Settings navigation" });
  const teams = navigation.getByRole("option", { name: "Teams", exact: true });
  await navigation.getByRole("option", { name: "Cloud settings", exact: true }).click();
  const cloud = cloudSurface(page);
  await expect(cloud.getByText("Connected to alex@example.test", { exact: true })).toBeVisible();
  expect((await request.patch("/v1/settings", { data: { teams_enabled: false } })).ok()).toBe(true);
  await expect(teams).toHaveCount(0);
  await expect(cloud.getByRole("button", { name: "Sign out", exact: true })).toBeVisible();
  await expect(cloud.getByRole("button", { name: /^Choose team:|^Project access$|^Create project$/ })).toHaveCount(0);
  expect((await request.patch("/v1/settings", { data: { teams_enabled: true } })).ok()).toBe(true);
  await teams.click();
  await expect(picker).toBeVisible();
});

test("Managed Extensions is independently opt-in and returns to Members when disabled", async ({ page, request }) => {
  const fixture = await teamSettingsFixture(page, request, { required: true });
  const team = await fixture.open("Teams");
  const tab = team.getByRole("tab", { name: "Managed Extensions", exact: true });
  const members = team.getByRole("tab", { name: "Members", exact: true });
  const checkbox = team.getByRole("checkbox", { name: "Manage Prompt Studio Cloud", exact: true });
  const setManaged = async (enabled: boolean) => {
    expect((await request.patch("/v1/settings", { data: { managed_extensions_enabled: enabled } })).ok()).toBe(true);
  };
  await expect(members).toBeVisible();
  await expect(tab).toHaveCount(0);
  await setManaged(true);
  await tab.click();
  await expect(checkbox).toBeChecked();
  await setManaged(false);
  await expect(tab).toHaveCount(0);
  await expect(checkbox).toHaveCount(0);
  await expect(members).toHaveAttribute("aria-selected", "true");
  await expect(team.getByText("Riley Chen", { exact: true })).toBeVisible();
  await setManaged(true);
  await tab.click();
  await expect(checkbox).toBeChecked();
  expect(fixture.writes).toEqual([]);
});
