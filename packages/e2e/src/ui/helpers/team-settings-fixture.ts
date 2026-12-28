import { type APIRequestContext, expect, type Page, type Route } from "@playwright/test";
import type {
  AccountStatus,
  TeamAccount,
  TeamExtensionPolicy,
  TeamInvitationView,
  TeamMember,
  TeamMembershipWrite,
  TeamOwnershipOffer,
} from "@pstdio/sdk/extensions";
import { folderProjectInput } from "../../helpers/folder-project";
import { revealTreeEntry } from "../../helpers/tree-entry";
import { openProjectSettings } from "./open-project-settings";

interface TeamSettingsFixtureOptions {
  role?: "owner" | "member";
  hasTeam?: boolean;
  required?: boolean;
  teamRelay?: boolean;
  ownerUnassigned?: boolean;
  joinWithLostResponse?: TeamAccount;
  lostJoinResponses?: number;
  ownership?: TeamOwnershipOffer;
  inspect?: (code: string) => Promise<TeamInvitationView>;
}

const openTeamSettings = async (page: Page, name: "Teams" | "Managed extensions", hasTeams: boolean) => {
  const navigation = page.getByRole("region", { name: "Settings navigation" });
  const entry = navigation.getByRole("option", { name: "Teams", exact: true });
  await expect(navigation).toBeVisible();
  // Teams registers after settings sync, which can overlap webview startup.
  await expect.poll(() => revealTreeEntry(page, navigation, entry), { timeout: 30_000 }).toBe(true);
  await entry.click();
  const frame = page.frameLocator('iframe[title="Teams"]');
  if (hasTeams)
    await frame
      .getByRole("tab", { name: name === "Managed extensions" ? "Managed Extensions" : "Members", exact: true })
      .click();
  return frame;
};

/** Browser/bridge fixture only. Manager authority and automatic installation have separate service/native qualification. */
export const teamSettingsFixture = async (
  page: Page,
  request: APIRequestContext,
  options: TeamSettingsFixtureOptions = {},
) => {
  const response = await request.post("/v1/projects", { data: folderProjectInput({ name: "Team settings journey" }) });
  expect(response.ok()).toBe(true);
  const { id: projectId } = await response.json();
  const role = options.role ?? "owner";
  const expected = { accountId: role === "owner" ? "alex" : "riley", managerOrigin: "https://accounts.example.test" };
  const team: TeamAccount = {
    accountId: "studio",
    name: "Studio Team",
    role,
    features: { relay: options.teamRelay ?? true },
  };
  const visibleInRelay = options.hasTeam !== false && !options.ownerUnassigned && team.features.relay;
  const account: AccountStatus = {
    login: {
      ...expected,
      deviceId: "fixture-device",
      relayOrigin: "https://relay.example.test",
      email: `${expected.accountId}@example.test`,
    },
    cloudProjects: visibleInRelay ? [projectId] : [],
    cloudProjectsLoaded: true,
    features: { relay: true },
    teamAccounts: options.hasTeam === false ? [] : [team],
    teamProjects: visibleInRelay ? { [projectId]: team.accountId } : {},
    teamProjectOwners: options.hasTeam === false ? {} : { [projectId]: team.accountId },
  };
  const members: TeamMember[] = [
    { userId: "alex", name: "Alex Morgan", role: "owner" },
    { userId: "riley", name: "Riley Chen", role: "member" },
  ];
  const writes: TeamMembershipWrite[] = [];
  const grants = options.ownerUnassigned ? ["riley"] : ["alex", "riley"];
  let offer: TeamOwnershipOffer | null = options.ownership ?? null;
  let codes: { id: string; expiresAt: string }[] = [];
  const descriptor = {
    extensionId: "pstdio.cloud",
    name: "Prompt Studio Cloud",
    version: "0.3.0",
    revision: "a".repeat(64),
    selectionId: "managed-selection",
  };
  let policy: TeamExtensionPolicy[] = options.required
    ? [{ extensionId: descriptor.extensionId, selectionId: descriptor.selectionId, required: descriptor }]
    : [];
  let syncState = visibleInRelay ? "synced" : "local";
  let joined = false;
  let lostJoinResponses = options.lostJoinResponses ?? 1;
  const acceptInvite = (route: Route) => {
    const newTeam = options.joinWithLostResponse;
    if (!newTeam) {
      account.teamAccounts = [team];
      return route.fulfill({ json: { state: "joined", accountId: team.accountId } });
    }
    if (!joined) {
      account.teamAccounts?.push(newTeam);
      joined = true;
    }
    if (lostJoinResponses > 0) {
      lostJoinResponses--;
      return route.abort("connectionreset");
    }
    return route.fulfill({ json: { state: "joined", accountId: newTeam.accountId } });
  };
  await page.route("**/v1/account", (route) => route.fulfill({ json: account }));
  await page.route("**/v1/account/devices*", (route) => route.fulfill({ json: [] }));
  await page.route(`**/v1/account/projects/${projectId}/sync*`, (route) => {
    if (route.request().method() === "DELETE") syncState = "local";
    return route.fulfill({ json: { state: syncState, offlineReady: false } });
  });
  await page.route("**/v1/account/teams", (route) => {
    const body = route.request().postDataJSON();
    expect(body.expected).toEqual(expected);
    const created = { ...team, accountId: "created-team", name: body.name, features: { relay: false } };
    account.teamAccounts?.push(created);
    return route.fulfill({ json: created });
  });
  const inspectInvite = async (code: string) => {
    if (options.joinWithLostResponse)
      return {
        state: joined ? "joined" : "pending",
        teamName: options.joinWithLostResponse.name,
        signedInEmail: account.login?.email,
      };
    return options.inspect
      ? options.inspect(code)
      : { state: "pending", teamName: team.name, signedInEmail: account.login?.email };
  };
  const answerOwnership = (input: Extract<TeamMembershipWrite, { op: "answerOwnership" }>) => {
    expect(input.offerId).toBe(offer?.id);
    if (input.decision === "accept" && offer) {
      team.role = offer.recipientUserId === expected.accountId ? "owner" : "member";
      for (const member of members) member.role = member.userId === offer.recipientUserId ? "owner" : "member";
    }
    offer = null;
  };
  const setProjectAccess = (input: Extract<TeamMembershipWrite, { op: "setProjectAccess" }>) => {
    expect(input.workbenchId).toBe(projectId);
    const index = grants.indexOf(input.userId);
    if (input.granted && index < 0) grants.push(input.userId);
    if (!input.granted && index >= 0) grants.splice(index, 1);
  };
  await page.route("**/v1/account/team-membership/read", async (route) => {
    const body = route.request().postDataJSON();
    expect(body.expected).toEqual(expected);
    const input = body.request;
    let result: unknown;
    if (input.accountId === "created-team") {
      if (input.op === "members")
        return route.fulfill({
          json: members
            .filter((member) => member.userId === expected.accountId)
            .map((member) => ({ ...member, role: "owner" })),
        });
      if (["projectAccess", "extensionPolicy", "inviteCodes"].includes(input.op)) return route.fulfill({ json: [] });
      if (input.op === "ownershipOffer") return route.fulfill({ json: null });
    }
    switch (input.op) {
      case "members":
        result = members;
        break;
      case "inviteCodes":
        result = codes;
        break;
      case "ownershipOffer":
        result = offer;
        break;
      case "extensionPolicy":
        result = policy;
        break;
      case "projectAccess":
        result = [{ workbenchId: projectId, name: "Team settings journey", userIds: grants }];
        break;
      case "inspectInviteCode":
        expect(route.request().url()).not.toContain(input.code);
        result = await inspectInvite(input.code);
        break;
      default:
        throw new Error(`Unexpected membership read: ${input.op}`);
    }
    await route.fulfill({ json: result });
  });
  await page.route("**/v1/account/team-membership/write", (route) => {
    const body = route.request().postDataJSON();
    expect(body.expected).toEqual(expected);
    const input: TeamMembershipWrite = body.request;
    writes.push(input);
    let result: unknown = { ok: true };
    switch (input.op) {
      case "inviteCode": {
        const invitation = { id: "desktop-invite", expiresAt: new Date(Date.now() + 86_400_000).toISOString() };
        codes.push(invitation);
        result = { ...invitation, code: "c".repeat(43) };
        break;
      }
      case "cancelInvitation":
        codes = codes.filter(({ id }) => id !== input.invitationId);
        break;
      case "removeMember": {
        const index = members.findIndex(({ userId }) => userId === input.userId);
        if (index >= 0) members.splice(index, 1);
        break;
      }
      case "manageExtension":
        expect(input.projectId).toBe(projectId);
        expect(input.instanceId).toBeTruthy();
        policy = [{ extensionId: descriptor.extensionId, selectionId: descriptor.selectionId, required: descriptor }];
        result = descriptor;
        break;
      case "unmanageExtension":
        expect(input.extensionId).toBe(descriptor.extensionId);
        policy = [{ extensionId: descriptor.extensionId, selectionId: "released-selection", required: null }];
        break;
      case "setProjectAccess":
        setProjectAccess(input);
        break;
      case "acceptInviteCode":
        return acceptInvite(route);
      case "offerOwnership":
        offer = { id: "offered-ownership", ownerUserId: expected.accountId, recipientUserId: input.recipientUserId };
        break;
      case "answerOwnership":
        answerOwnership(input);
        break;
      case "leave":
        account.teamAccounts = account.teamAccounts?.filter((item) => item.accountId !== input.accountId);
        break;
      default:
        throw new Error(`Unexpected membership write: ${input.op}`);
    }
    return route.fulfill({ json: result });
  });
  await page.addInitScript(() => {
    if (window === window.top) localStorage.setItem("onboarding-complete", "true");
  });
  await page.goto(`/projects/${projectId}/`);
  await openProjectSettings(page);
  const open = (name: "Teams" | "Managed extensions") => openTeamSettings(page, name, !!account.teamAccounts?.length);
  return { projectId, expected, team, account, members, writes, open };
};
