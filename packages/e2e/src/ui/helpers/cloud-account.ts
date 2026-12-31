import type { APIRequestContext, Page } from "@playwright/test";
import type { BillingStatus } from "@pstdio/sdk/client";
import { accountEvents } from "@pstdio/sdk/extensions";
import { folderProjectInput } from "../../helpers/folder-project";

const managerOrigin = "https://accounts.example.test";

const projectIn = (url: URL) => url.pathname.split("/")[4] ?? "";

export interface PretendTeam {
  accountId: string;
  name: string;
  role: "owner" | "member";
  relay?: boolean;
}

/** The amounts are invented. Prices only ever come from the payment provider. */
export const pretendPlan = (change: Partial<BillingStatus> = {}, seats = 1, usedSeats = seats): BillingStatus => ({
  state: "none",
  currency: "eur",
  interval: "month",
  taxIncluded: true,
  lines: [{ kind: "seat", count: seats, amount: 725, total: seats * 725 }],
  total: seats * 725,
  usedSeats,
  ...change,
});

/** Answers the app's Cloud requests like a signed-in service, and keeps where each project syncs. */
export const pretendCloud = async (page: Page, request: APIRequestContext, input: { signedIn: boolean }) => {
  const state = {
    signedIn: input.signedIn,
    accountId: "personal-account",
    access: true,
    /** False while the service cannot be reached after the app started. */
    reachable: true,
    loginAttempt: undefined as { id: string; status: "pending" | "complete" } | undefined,
    teams: [] as PretendTeam[],
    /** "you", or the account ID of a team. */
    places: {} as Record<string, string>,
    /** The team that this device's copy belongs to, also after the person left it. */
    copyOwners: {} as Record<string, string>,
    cloudOnly: [] as { id: string; name: string; teamId?: string }[],
    refuseMoves: undefined as string | undefined,
    /** Cloud answers a move before it has finished. The test then calls `finishMove`. */
    slowMoves: false,
    moving: {} as Record<string, string>,
    refuseInvites: undefined as string | undefined,
    /** Null for a Cloud service without payments. */
    billing: null as BillingStatus | null,
    refuseBilling: undefined as string | undefined,
    /** The bank asks the person to confirm the payment for more seats in the browser. */
    confirmSeats: false,
    /** Seats that were removed again in this period. */
    paidSeats: 0,
    /** The part of the paid period that is left. */
    periodLeft: 0.5,
    invites: 0,
    /** Runs when the app asks for the newest projects of the teams. */
    refreshed: () => {},
    calls: [] as { method: string; path: string; body?: unknown }[],
  };
  const teamAccount = ({ relay = true, ...team }: PretendTeam) => ({ ...team, features: { relay } });
  const hasAccess = (place: string) =>
    place === "you" ? state.access : (state.teams.find((team) => team.accountId === place)?.relay ?? true);
  const inPlace = (matches: (place: string) => boolean) =>
    Object.entries(state.places).filter(([, place]) => matches(place));
  const idOf = (place: string) => (place === "you" ? state.accountId : place);
  const withIds = (places: [string, string][]) => Object.fromEntries(places.map(([id, place]) => [id, idOf(place)]));

  const account = () => ({
    login: state.signedIn
      ? {
          accountId: state.accountId,
          deviceId: "this-device",
          managerOrigin,
          relayOrigin: "https://relay.example.test",
          email: "alex@example.test",
        }
      : null,
    loginAttempt: state.loginAttempt,
    features: state.signedIn && state.reachable ? { relay: state.access } : null,
    cloudProjectsLoaded: state.reachable,
    cloudProjects: inPlace((place) => place === "you" && hasAccess(place)).map(([id]) => id),
    teamProjects: !state.reachable
      ? undefined
      : Object.fromEntries(inPlace((place) => place !== "you" && hasAccess(place))),
    // Cloud lists no projects for an account without access, and says which ones wait for it.
    pausedProjects: state.signedIn && state.reachable ? withIds(inPlace((place) => !hasAccess(place))) : undefined,
    teamProjectOwners: { ...state.copyOwners, ...Object.fromEntries(inPlace((place) => place !== "you")) },
    movingProjects: state.signedIn ? withIds(Object.entries(state.moving)) : undefined,
    teamAccounts: state.signedIn && state.reachable ? state.teams.map(teamAccount) : [],
  });
  const catalog = (scope: string) => ({
    account: { accountId: scope, managerOrigin },
    membershipKnown: true,
    projects: state.cloudOnly
      .filter(({ teamId }) => (teamId ?? state.accountId) === scope)
      .map(({ id, name }) => ({
        id,
        name,
        presence: "cloud-only",
        online: true,
        actions: { removeLocal: false, download: true, deleteCloud: false },
      })),
    deletions: [],
  });
  // biome-ignore lint/suspicious/noExplicitAny: each request has its own small body
  const answers: Record<string, (body: any, url: URL) => unknown> = {
    "GET ": account,
    "GET /deployment": () => ({
      signInProviders: ["google", "microsoft"],
      deploymentOrigin: null,
      managerOrigin,
      activeManagerOrigin: null,
    }),
    "POST /login": ({ provider }) => {
      state.loginAttempt = { id: "attempt", status: "pending" };
      return { id: "attempt", url: `${managerOrigin}/sign-in?provider=${provider}` };
    },
    "GET /login/attempt": () => ({ status: "pending" }),
    "DELETE /login/attempt": () => {
      state.loginAttempt = undefined;
      return { ok: true, status: "failed" };
    },
    "GET /devices": () => [],
    "POST /team-membership/read": () => [
      { userId: "alex", name: "Alex Kim", role: "owner" },
      { userId: "morgan", name: "Morgan Lee", role: "member" },
    ],
    "GET /billing": () =>
      state.refuseBilling
        ? Response.json({ error: state.refuseBilling }, { status: 400 })
        : Response.json(state.billing),
    "POST /billing/checkout": () => ({ url: `${managerOrigin}/pay` }),
    // Half of the month is left.
    "GET /billing/seats": (_body, url) => {
      const seats = Number(url.searchParams.get("seats"));
      const paidSeats = Math.max(state.billing?.lines[0]?.count ?? 0, state.paidSeats);
      const more = Math.max(seats - paidSeats, 0);
      return { seats, dueNow: more * 725 * state.periodLeft, total: seats * 725, paidSeats };
    },
    "POST /billing/seats": ({ seats }) => {
      if (state.confirmSeats) return { status: state.billing, url: `${managerOrigin}/confirm` };
      const { nextPayment, usedSeats } = state.billing!;
      state.billing = pretendPlan({ state: "active", nextPayment }, seats, usedSeats);
      return { status: state.billing };
    },
    "POST /billing/portal": () => ({ url: `${managerOrigin}/invoices` }),
    "POST /billing/cancellation": ({ cancel }) => {
      const date = "2030-05-17T12:00:00.000Z";
      state.billing = pretendPlan({ state: "active", ...(cancel ? { endsOn: date } : { nextPayment: date }) }, 3);
      return state.billing;
    },
    "GET /teams": (_body, url) => {
      if (url.searchParams.has("refresh")) state.refreshed();
      if (!state.reachable) return Response.json({ error: "Cloud is away" }, { status: 400 });
      return state.teams.map(teamAccount);
    },
    "POST /team-membership/write": () => {
      const seats = state.billing?.lines[0]?.count;
      const free = state.billing && seats ? seats - state.billing.usedSeats : 10;
      if (state.refuseInvites) return Response.json({ error: state.refuseInvites }, { status: 400 });
      if (free <= 0)
        return Response.json({ error: "Every seat is used. Add a seat to invite more people." }, { status: 402 });
      state.invites += 1;
      return {
        id: `invite-${state.invites}`,
        url: `${managerOrigin}/team-invitation#link-${state.invites}`,
        expiresAt: "2030-05-17T12:00:00.000Z",
        usesLeft: Math.min(free, 10),
      };
    },
    "POST /teams": ({ name }) => {
      const team: PretendTeam = {
        accountId: state.teams.length ? `team-${state.teams.length + 1}` : "new-team",
        name,
        role: "owner",
      };
      state.teams.push(team);
      return teamAccount(team);
    },
    "GET /projects": (_body, url) => catalog(url.searchParams.get("accountId") ?? state.accountId),
  };
  const projectAnswers: typeof answers = {
    "PUT place": ({ teamAccountId }, url) => {
      if (state.refuseMoves) return Response.json({ error: state.refuseMoves }, { status: 400 });
      const to = teamAccountId ?? "you";
      if (state.slowMoves && state.places[projectIn(url)] !== to) {
        state.moving[projectIn(url)] = to;
        return { state: "moving" };
      }
      delete state.moving[projectIn(url)];
      state.places[projectIn(url)] = to;
      return { state: "moved" };
    },
    "DELETE ": (_body, url) => {
      if (state.refuseMoves) return Response.json({ error: state.refuseMoves }, { status: 400 });
      delete state.moving[projectIn(url)];
      delete state.places[projectIn(url)];
      return { ok: true };
    },
    "GET sync": () => ({ state: "synced", offlineReady: true, sources: [] }),
  };

  await page.route(/\/v1\/account(?:\/.*)?(?:\?.*)?$/, async (route) => {
    const call = route.request();
    const url = new URL(call.url());
    const path = url.pathname.replace("/v1/account", "");
    const method = call.method();
    const body = method === "GET" ? undefined : call.postDataJSON();
    if (method !== "GET") state.calls.push({ method, path, body });
    const answer =
      answers[`${method} ${path}`] ??
      (projectIn(url) ? projectAnswers[`${method} ${path.split("/")[3] ?? ""}`] : undefined);
    if (!answer) return route.continue();
    const result = answer(body, url);
    if (result instanceof Response) return route.fulfill({ status: result.status, json: await result.json() });
    return route.fulfill({ json: result });
  });

  /** Tells the open app that something about the account changed. */
  const changed = async (projectId: string) => {
    await request.post(`/v1/projects/${projectId}/extensions/events/dispatch`, {
      data: { eventId: accountEvents.changed.id, payload: {} },
    });
  };
  return {
    state,
    managerOrigin,
    changed,
    async finishMove(projectId: string) {
      state.places[projectId] = state.moving[projectId];
      delete state.moving[projectId];
      await changed(projectId);
    },
    async openProject(name: string) {
      const created = await request.post("/v1/projects", { data: folderProjectInput({ name }) });
      const { id } = await created.json();
      await page.addInitScript(() => {
        if (window === window.top) localStorage.setItem("onboarding-complete", "true");
      });
      await page.goto(`/projects/${id}/`);
      return id as string;
    },
  };
};

/** The one Cloud item in the status bar, with the title that it has while Teams is on. */
export const cloudItem = (page: Page) =>
  page.locator("footer").getByRole("button", { name: "Prompt Studio Cloud", exact: true });

export const openCloudWidget = async (page: Page) => {
  await cloudItem(page).click();
  return page.getByRole("dialog", { name: "Prompt Studio Cloud", exact: true });
};
