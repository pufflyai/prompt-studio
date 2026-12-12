import {
  type AccountStatus,
  createWebviewClient,
  type TeamExtensionPolicy,
  type TeamMember,
  type TeamMembershipRead,
  type TeamMembershipWrite,
  type TeamOwnershipOffer,
} from "@pstdio/sdk/extensions";
import type { cloudCommands } from "./project-state";

const initialState = (role: string, state: string) => {
  const userId = role === "owner" ? "alex" : "morgan";
  const people: TeamMember[] = [
    { userId: "alex", name: "Alex Morgan", role: "owner" },
    { userId: "morgan", name: "Morgan Lee", role: "member" },
    { userId: "lana", name: "Lana Steiner", role: "member" },
    { userId: "sofia", name: "Sofia Davis", role: "member" },
    { userId: "drew", name: "Drew Cano", role: "member" },
  ];
  const team = {
    accountId: "studio",
    name: "Studio Team",
    role: role as "owner" | "member",
    features: { relay: true },
  };
  const account: AccountStatus = {
    login: {
      accountId: userId,
      deviceId: "canvas-device",
      managerOrigin: "https://accounts.example.test",
      relayOrigin: "https://relay.example.test",
      email: `${userId}@example.test`,
    },
    cloudProjects: [],
    cloudProjectsLoaded: true,
    features: { relay: true },
    teamAccounts: state === "no-team" ? [] : [team],
  };
  const projects = [
    { workbenchId: "launch", name: "Product launch", userIds: ["alex", "morgan", "lana"] },
    { workbenchId: "research", name: "Research", userIds: ["alex", "sofia"] },
    { workbenchId: "website", name: "Website", userIds: ["alex", "drew"] },
  ];
  const sources = [
    {
      extensionId: "pstdio.notes",
      instanceId: "notes",
      name: "Notes",
      publisher: "Prompt Studio",
      version: "0.48.0",
      icon: "notebook-pen",
    },
    {
      extensionId: "pstdio.planner",
      instanceId: "planner",
      name: "Planner",
      publisher: "Prompt Studio",
      version: "0.48.0",
      icon: "list-checks",
    },
    {
      extensionId: "pstdio.files",
      instanceId: "files",
      name: "Files",
      publisher: "Prompt Studio",
      version: "0.48.0",
      icon: "folder",
    },
  ];
  const policy: TeamExtensionPolicy[] = sources.slice(0, 2).map((source) => ({
    extensionId: source.extensionId,
    selectionId: "canvas-selection",
    required: { ...source, revision: "a".repeat(64), selectionId: "canvas-selection" },
  }));
  return {
    userId,
    people,
    team,
    account,
    projects,
    sources,
    policy,
    offer: null as TeamOwnershipOffer | null,
    codes: [] as { id: string; expiresAt: string }[],
    version: 0,
  };
};
type Fixture = ReturnType<typeof initialState>;
const readMembership = (data: Fixture, request: TeamMembershipRead) => {
  switch (request.op) {
    case "members":
      return structuredClone(data.people);
    case "projectAccess":
      return structuredClone(data.projects);
    case "extensionPolicy":
      return structuredClone(data.policy);
    case "inviteCodes":
      return structuredClone(data.codes);
    case "ownershipOffer":
      return structuredClone(data.offer);
    case "inspectInviteCode":
      return { state: "pending", teamName: data.team.name, signedInEmail: data.account.login!.email };
  }
};
const writeMembership = (data: Fixture, request: TeamMembershipWrite) => {
  switch (request.op) {
    case "inviteCode": {
      const code = { id: `invite-${++data.version}`, expiresAt: new Date(Date.now() + 604800000).toISOString() };
      data.codes.push(code);
      return { ...code, code: "c".repeat(43) };
    }
    case "cancelInvitation":
      data.codes = data.codes.filter(({ id }) => id !== request.invitationId);
      break;
    case "removeMember": {
      data.people = data.people.filter(({ userId }) => userId !== request.userId);
      for (const project of data.projects) project.userIds = project.userIds.filter((id) => id !== request.userId);
      break;
    }
    case "setProjectAccess": {
      const project = data.projects.find(({ workbenchId }) => workbenchId === request.workbenchId)!;
      project.userIds = request.granted
        ? [...new Set([...project.userIds, request.userId])]
        : project.userIds.filter((id) => id !== request.userId);
      break;
    }
    case "manageExtension": {
      const source = data.sources.find(({ instanceId }) => instanceId === request.instanceId)!;
      const selectionId = `selection-${++data.version}`;
      data.policy = [
        ...data.policy.filter(({ extensionId }) => extensionId !== source.extensionId),
        {
          extensionId: source.extensionId,
          selectionId,
          required: { ...source, revision: "a".repeat(64), selectionId },
        },
      ];
      break;
    }
    case "unmanageExtension":
      data.policy = data.policy.filter(({ extensionId }) => extensionId !== request.extensionId);
      break;
    default:
      return writeAdministration(data, request);
  }
  return { ok: true };
};
const writeAdministration = (data: Fixture, request: TeamMembershipWrite) => {
  switch (request.op) {
    case "offerOwnership":
      data.offer = { id: "canvas-offer", ownerUserId: data.userId, recipientUserId: request.recipientUserId };
      break;
    case "answerOwnership": {
      if (request.decision === "accept" && data.offer) {
        for (const person of data.people)
          person.role = person.userId === data.offer.recipientUserId ? "owner" : "member";
        data.team.role = "owner";
      }
      data.offer = null;
      break;
    }
    case "leave":
      data.account.teamAccounts = [];
      break;
    case "acceptInviteCode":
      data.account.teamAccounts = [data.team];
      return { state: "joined", accountId: data.team.accountId };
  }
  return { ok: true };
};
interface CallParams {
  op: string;
  query: { operation: string };
  operation: string;
  request: unknown;
  name: string;
}
/** Canvas-only account bridge: all records and actions stay in this frame. */
export const createTeamSettingsFixture = (role: string, state: string) => {
  const data = initialState(role, state);
  let failed = false;
  const snapshot = (value: unknown) => ({
    generation: 1,
    version: ++data.version,
    data: structuredClone(value),
    stale: false,
    fetching: false,
  });
  const readAccount = (params: CallParams) => {
    if (params.op === "query") return params.query.operation === "close" ? undefined : snapshot(data.account);
    if (params.op === "readTeamMembership") return readMembership(data, params.request as TeamMembershipRead);
    throw new Error("Synthetic account read is unavailable");
  };
  const manageAccount = (params: CallParams) => {
    if (params.op === "writeTeamMembership") return writeMembership(data, params.request as TeamMembershipWrite);
    if (params.op === "createTeam") {
      const created = { ...data.team, accountId: `team-${++data.version}`, name: params.name, role: "owner" as const };
      data.account.teamAccounts!.push(created);
      return structuredClone(created);
    }
    throw new Error("Synthetic account change is unavailable");
  };
  const call = async (method: string, params: CallParams) => {
    if (state === "loading") return new Promise(() => {});
    if (state === "error" && !failed) {
      failed = true;
      throw new Error("Couldn't load this team. Try again.");
    }
    switch (method) {
      case "commands.query":
        return params.operation === "close" ? undefined : snapshot(data.sources);
      case "account.read":
        return readAccount(params);
      case "account.manage":
        return manageAccount(params);
      default:
        throw new Error(`Synthetic Canvas does not support ${method}`);
    }
  };
  return createWebviewClient<typeof cloudCommands>({
    extensionId: "pstdio.cloud",
    call,
    propsStore: {
      get: () => ({
        projectId: "canvas-project",
        themePreference: "dark",
        locale: "en",
        pageParams: {},
        translations: {},
        commandQueries: { owner: "canvas", values: [] },
        serviceQueries: { account: { owner: "canvas", values: [] } },
      }),
      subscribe: () => () => {},
    },
    onEvent: () => () => {},
  } as unknown as Parameters<typeof createWebviewClient>[0]);
};
