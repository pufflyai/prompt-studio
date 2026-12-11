import { expect, test } from "@playwright/test";
import { teamSettingsFixture } from "./helpers/team-settings-fixture";

test("Team settings creates a team and opens project creation for its selected account", async ({ page, request }) => {
  // Critical: creation remains reachable after moving team administration out of Cloud's account card.
  const fixture = await teamSettingsFixture(page, request, { hasTeam: false });
  const settings = await fixture.open("Teams");
  await settings.getByRole("button", { name: "Create team", exact: true }).click();
  await settings.getByRole("textbox", { name: "Team name", exact: true }).fill("New Team");
  await settings.getByRole("button", { name: "Create", exact: true }).click();
  await expect(settings.getByRole("button", { name: /^Choose team: / })).toHaveText(/New Team/);
  await settings.getByRole("tab", { name: "Projects", exact: true }).click();
  await expect(settings.getByRole("button", { name: "Create project", exact: true })).toBeDisabled();
  fixture.team.features.relay = true;
  fixture.account.teamAccounts?.push(fixture.team);
  await page.reload();
  const cloud = await fixture.open("Teams");
  await cloud.getByRole("button", { name: /^Choose team: / }).click();
  await cloud.getByRole("menuitem", { name: "Studio Team", exact: true }).click();
  await cloud.getByRole("tab", { name: "Projects", exact: true }).click();
  await cloud.getByRole("button", { name: "Create project", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Create project", exact: true });
  await expect(dialog.getByText("Account Studio Team", { exact: true })).toBeVisible();
  await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
});

test("creating another team replaces the selected team's page", async ({ page, request }) => {
  // Critical: the previous team's roster and actions must not stay mounted beside the new team.
  const fixture = await teamSettingsFixture(page, request);
  const settings = await fixture.open("Teams");
  await expect(settings.getByRole("button", { name: `Choose team: ${fixture.team.name}`, exact: true })).toBeVisible();
  await settings.getByRole("button", { name: "Create team", exact: true }).click();
  await settings.getByRole("textbox", { name: "Team name", exact: true }).fill("Second Team");
  await settings.getByRole("button", { name: "Create", exact: true }).click();
  await expect(settings.getByRole("button", { name: "Choose team: Second Team", exact: true })).toBeVisible();
  await expect(settings.getByRole("button", { name: /^Choose team: / })).toHaveCount(1);
  await expect(settings.getByRole("button", { name: "Invite member", exact: true })).toHaveCount(1);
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
  await settings.getByRole("button", { name: "Invite member", exact: true }).click();
  const invitation = settings.getByRole("dialog", { name: "Invite member", exact: true });
  await expect(invitation.getByRole("textbox", { name: "Team invite code", exact: true })).toHaveValue("c".repeat(43));
  await expect(invitation.getByRole("textbox", { name: /email|tenant|object/i })).toHaveCount(0);
  await expect(invitation.getByRole("button", { name: "Copy invite code", exact: true })).toBeVisible();
  await invitation.getByRole("button", { name: "Copy invite code", exact: true }).click();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe("c".repeat(43));
  await invitation.getByRole("button", { name: "Done", exact: true }).click();
  await settings.getByRole("button", { name: "Remove Riley Chen", exact: true }).click();
  const remove = settings.getByRole("dialog");
  await expect(settings.getByText("Riley Chen", { exact: true })).toBeVisible();
  await remove.getByRole("button", { name: "Remove member", exact: true }).click();
  await expect(settings.getByText("Riley Chen", { exact: true })).toHaveCount(0);
  expect(fixture.writes.map(({ op }) => op)).toEqual(["inviteCode", "removeMember"]);
});

test("managed settings selects a verified source instance and releases its current policy selection", async ({
  page,
  request,
}) => {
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
  await expect(
    settings.getByRole("button", { name: `Use version ${version} from this project`, exact: true }),
  ).toBeVisible();
  await checkbox.press("Space");
  await expect(checkbox).not.toBeChecked();
  expect(fixture.writes[1]).toEqual({
    op: "unmanageExtension",
    accountId: fixture.team.accountId,
    extensionId: "pstdio.cloud",
    expectedSelection: "managed-selection",
  });
});

test("members see managed policy read-only and retain project access and ownership handover controls", async ({
  page,
  request,
}) => {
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
  await expect(team.getByRole("button", { name: "Invite member", exact: true })).toHaveCount(0);
  await expect(team.getByRole("button", { name: "Remove Alex Morgan", exact: true })).toHaveCount(0);
  const cloud = await fixture.open("Teams");
  await cloud.getByRole("tab", { name: "Projects", exact: true }).click();
  await cloud.getByRole("button", { name: "Project access for Team settings journey", exact: true }).click();
  await cloud.getByRole("checkbox", { name: "Project access for Alex Morgan", exact: true }).press("Space");
  await cloud.getByRole("dialog").getByRole("button", { name: "Revoke access", exact: true }).click();
  await expect(cloud.getByRole("checkbox", { name: "Project access for Alex Morgan", exact: true })).not.toBeChecked();
  await page
    .getByRole("region", { name: "Settings navigation" })
    .getByRole("option", { name: "Cloud settings", exact: true })
    .click();
  await expect(page.getByRole("button", { name: "Make local", exact: true })).toBeEnabled();
  expect(fixture.writes[0]).toEqual({
    op: "setProjectAccess",
    accountId: fixture.team.accountId,
    workbenchId: fixture.projectId,
    userId: "alex",
    granted: false,
  });
  await fixture.open("Teams");
  await team.getByRole("button", { name: "Team actions", exact: true }).click();
  await team.getByRole("button", { name: "Accept ownership", exact: true }).click();
  await expect(team.getByRole("button", { name: "Invite member", exact: true })).toBeVisible();
  expect(fixture.writes[1]).toEqual({
    op: "answerOwnership",
    accountId: fixture.team.accountId,
    offerId: "ownership-offer",
    decision: "accept",
  });
});

for (const role of ["owner", "member"] as const) {
  test(`a team ${role} can manage project access while relay is disabled`, async ({ page, request }) => {
    const ownerUnassigned = role === "owner";
    const fixture = await teamSettingsFixture(page, request, { role, ownerUnassigned, teamRelay: false });
    const cloud = await fixture.open("Teams");
    await cloud.getByRole("tab", { name: "Projects", exact: true }).click();
    await cloud.getByRole("button", { name: "Project access for Team settings journey", exact: true }).click();
    const owner = cloud.getByRole("checkbox", { name: "Project access for Alex Morgan", exact: true });
    const member = cloud.getByRole("checkbox", { name: "Project access for Riley Chen", exact: true });
    await expect(owner).toBeChecked({ checked: !ownerUnassigned });
    await expect(member).toBeChecked();
    const otherMember = ownerUnassigned ? member : owner;
    await otherMember.press("Space");
    await cloud.getByRole("dialog").getByRole("button", { name: "Revoke access", exact: true }).click();
    await expect(otherMember).not.toBeChecked();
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
  await settings.getByRole("button", { name: "Join team", exact: true }).click();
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
  await settings.getByRole("button", { name: "Join team", exact: true }).click();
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
  await settings.getByRole("button", { name: "Join team", exact: true }).click();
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

test("Cloud groups settings and a team's members, extensions and projects", async ({ page, request }) => {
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
  await team.getByRole("tab", { name: "Managed extensions", exact: true }).click();
  await expect(team.getByRole("checkbox", { name: "Manage Prompt Studio Cloud", exact: true })).toBeEnabled();
  await team.getByRole("tab", { name: "Managed extensions", exact: true }).press("ArrowRight");
  await expect(team.getByRole("tab", { name: "Projects", exact: true })).toBeFocused();
  await expect(team.getByText("Team settings journey", { exact: true })).toBeVisible();
  await team.getByRole("button", { name: "Project access for Team settings journey", exact: true }).click();
  const access = team.getByRole("checkbox", { name: "Project access for Riley Chen", exact: true });
  await expect(access).toBeChecked();
  await access.press("Space");
  await team.getByRole("dialog").getByRole("button", { name: "Revoke access", exact: true }).click();
  await expect(access).not.toBeChecked();
  expect(fixture.writes[0]).toMatchObject({
    op: "setProjectAccess",
    accountId: fixture.team.accountId,
    workbenchId: fixture.projectId,
    userId: "riley",
    granted: false,
  });
  await team.getByRole("button", { name: "Create project", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Create project", exact: true });
  await expect(dialog.getByText("Account Studio Team", { exact: true })).toBeVisible();
  await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
  await settings.click();
  const identity = page.getByRole("group", { name: "Cloud account", exact: true });
  await expect(identity.getByText("alex@example.test", { exact: true })).toBeVisible();
  await expect(identity.getByRole("button", { name: "Sign out", exact: true })).toBeVisible();
});

test("a membership write completing after switching tabs refreshes the retained invitation list", async ({
  page,
  request,
}) => {
  // Critical: a completed revoke must not remain visible as an active invitation after returning to Members.
  const fixture = await teamSettingsFixture(page, request);
  const team = await fixture.open("Teams");
  await team.getByRole("button", { name: "Invite member", exact: true }).click();
  const dialog = team.getByRole("dialog", { name: "Invite member", exact: true });
  await expect(dialog.getByRole("textbox", { name: "Team invite code", exact: true })).toHaveValue("c".repeat(43));
  await dialog.getByRole("button", { name: "Done", exact: true }).click();
  await team.getByRole("button", { name: "Team actions", exact: true }).click();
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
    await team.getByRole("tab", { name: "Projects", exact: true }).click();
    release.resolve();
    await completed;
    await team.getByRole("tab", { name: "Members", exact: true }).click();
    await team.getByRole("button", { name: "Team actions", exact: true }).click();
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
  await team.getByRole("button", { name: "Team actions", exact: true }).click();
  await expect.poll(() => reads.includes("inviteCodes") && reads.includes("ownershipOffer")).toBe(true);
});
