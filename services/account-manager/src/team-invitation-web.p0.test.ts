import { expect, test } from "bun:test";
import { runInNewContext } from "node:vm";
import { teamInvitationWeb } from "./team-invitation-web";

const origin = "https://accounts.example.test";
const page = "/accounts/v1/team-invitation";
const url = origin + page;
const secret = "a".repeat(43);

type Item = { label: string; disabled: boolean; href?: string; onclick?: () => Promise<void> };

/** Runs the page's own script against the few browser objects it uses. */
const openPage = async (respond: Record<string, (body: unknown) => Response>, hash = `#${secret}`) => {
  // Serving this page needs no human session. Its POST requests are exercised separately by the authority integration.
  const html = await teamInvitationWeb(
    {} as Parameters<typeof teamInvitationWeb>[0],
    origin,
    new Request(url),
    "/v1/team-invitation",
  );
  const script = (await html.text()).match(/<script>([\s\S]+)<\/script>/)?.[1];
  if (!script) throw new Error("Invitation script missing");
  let items: Item[] = [];
  const text = () => ({ textContent: "" });
  const nodes = { "#message": text(), h1: text(), "#identity": text() };
  const actions = {
    get firstElementChild() {
      return items[0];
    },
    replaceChildren: (...next: Item[]) => (items = next),
  };
  const storage = new Map<string, string>();
  const state = { navigation: undefined as URL | undefined };
  const location = { pathname: page, hash, search: "", origin, assign: (target: URL) => (state.navigation = target) };
  let hashChanged: (() => Promise<void>) | undefined;
  const context = {
    URL,
    URLSearchParams,
    location,
    history: {
      replaceState: () => {
        location.hash = "";
        location.search = "";
      },
    },
    window: { addEventListener: (_event: string, listener: () => Promise<void>) => (hashChanged = listener) },
    document: {
      querySelector: (name: string) => (name === "#actions" ? actions : nodes[name as keyof typeof nodes]),
      createElement: () => {
        const item: Item & { append: (label: string) => void } = {
          label: "",
          disabled: false,
          append: (label) => (item.label = label),
        };
        return item;
      },
    },
    sessionStorage: {
      getItem: (key: string) => storage.get(key) ?? null,
      setItem: storage.set.bind(storage),
      removeItem: storage.delete.bind(storage),
    },
    fetch: async (path: string, init: RequestInit) =>
      respond[path.slice("/accounts".length)](JSON.parse(String(init.body))),
  };
  await runInNewContext(script, context);
  return {
    location,
    storage,
    state,
    message: () => nodes["#message"].textContent,
    title: () => nodes.h1.textContent,
    identity: () => nodes["#identity"].textContent,
    labels: () => items.map(({ label }) => label),
    link: (label: string) => items.find((item) => item.label === label)?.href,
    press: (label: string) => items.find((item) => item.label === label)!.onclick!(),
    open: async (next: string) => {
      location.hash = next;
      await hashChanged?.();
    },
    /** Loads the page again in the same tab, as a return from sign-in does. */
    reload: () => runInNewContext(script, context),
  };
};

const inspect = "/v1/team-invitation/inspect";
const accept = "/v1/team-invitation/accept";
const signIn = "/api/auth/sign-in/social";
const microsoft = "https://login.microsoftonline.com/common/oauth2/v2.0/authorize?state=test";

test("invitation failure can be retried and terminal outcomes clear the link", async () => {
  let inspection = Response.json({
    state: "pending",
    teamName: "Studio Team",
    signedInEmail: "recipient@example.test",
  });
  let status = 503;
  const view = await openPage({
    [signIn]: (body) => {
      expect(body).toEqual({ provider: "microsoft", callbackURL: url, errorCallbackURL: `${url}/sign-in-error` });
      return Response.json({ url: microsoft });
    },
    [inspect]: () => inspection.clone(),
    [accept]: () => new Response(null, { status }),
  });

  expect(view.labels()).toEqual(["Join team"]);
  await view.press("Join team");
  expect(view.message()).toBe("The account service could not finish that action. Try again.");
  expect(view.storage.get(page)).toBe(secret);

  status = 200;
  await view.press("Join team");
  expect(view.message()).toBe("Open the app to get started.");
  expect(view.labels()).toEqual(["Open Prompt Studio", "Download Prompt Studio"]);
  expect(view.storage.has(page)).toBe(false);

  inspection = Response.json({ providers: ["google"] }, { status: 401 });
  await view.open(`#${"b".repeat(43)}`);
  expect(view.labels()).toEqual(["Continue with Google"]);
  expect(view.title()).toBe("Team invitation");
  expect(view.identity()).toBe("");
  expect(view.location.hash).toBe("");

  inspection = Response.json({ providers: ["microsoft"] }, { status: 401 });
  await view.open(`#${"m".repeat(43)}`);
  await view.press("Continue with Microsoft");
  expect(view.state.navigation?.hostname).toBe("login.microsoftonline.com");
  expect(view.location.hash).toBe("");

  view.location.search = "?sign-in=retry";
  await view.open("");
  expect(view.location.search).toBe("");
  expect(view.message()).toBe("Sign-in did not complete. Try again.");
  expect(view.labels()).toEqual(["Continue with Microsoft"]);
  expect(view.storage.get(page)).toBe("m".repeat(43));

  // A personal invitation still asks before joining, also after a sign-in.
  inspection = Response.json({ state: "pending", teamName: "Studio Team" });
  await view.reload();
  expect(view.labels()).toEqual(["Join team"]);

  inspection = Response.json({ state: "expired" });
  await view.open(`#${"c".repeat(43)}`);
  expect(view.message()).toBe("This invitation expired.");
  expect(view.labels()).toEqual([]);
  expect(view.storage.has(page)).toBe(false);
});

test("a link names the team, joins after the sign-in it asked for and opens the project", async () => {
  const team = { link: true, teamName: "Studio Team", inviter: "Alex Morgan" };
  const providers = ["google", "microsoft", "github"];
  let inspection = Response.json({ ...team, providers }, { status: 401 });
  let joins = 0;
  let projectId: string | undefined = "launch plan";
  const view = await openPage({
    [signIn]: () => Response.json({ url: microsoft }),
    [inspect]: () => inspection.clone(),
    "/api/auth/sign-out": () => {
      inspection = Response.json({ ...team, providers }, { status: 401 });
      return Response.json({});
    },
    [accept]: () => {
      joins += 1;
      return Response.json({ ...team, state: "joined", projectId });
    },
  });
  expect(view.title()).toBe("Alex Morgan invited you to Studio Team");
  expect(view.message()).toBe("Sign in to join.");
  expect(view.labels()).toEqual(["Continue with Google", "Continue with Microsoft", "Continue with GitHub"]);
  await view.press("Continue with Microsoft");
  expect(view.state.navigation?.searchParams.has("prompt")).toBe(false);

  inspection = Response.json({ ...team, state: "pending", signedInAs: "morgan@example.test", opensAllProjects: true });
  await view.reload();
  expect(joins).toBe(1);
  expect(view.title()).toBe("You are in Studio Team");
  expect(view.link("Open Prompt Studio")).toBe(
    "pst://extension-resource/project/launch%20plan?extensionId=pstdio&projectId=launch%20plan",
  );
  expect(view.link("Download Prompt Studio")).toBe("https://prompt.studio");

  // Someone who was signed in already must choose to join.
  await view.open(`#${"b".repeat(43)}`);
  expect(joins).toBe(1);
  expect(view.identity()).toBe("Signed in as morgan@example.test");
  expect(view.message()).toBe("You will be able to open every project in this team.");
  expect(view.labels()).toEqual(["Join team", "Use another account"]);

  // The provider must ask which account to use, and the page must ask before it joins with that one.
  await view.press("Use another account");
  await view.press("Continue with Microsoft");
  expect(view.state.navigation?.searchParams.get("prompt")).toBe("select_account");
  inspection = Response.json({ ...team, state: "pending", signedInAs: "morgan@work.test", opensAllProjects: true });
  await view.reload();
  expect(joins).toBe(1);
  expect(view.identity()).toBe("Signed in as morgan@work.test");
  expect(view.labels()).toEqual(["Join team", "Use another account"]);

  // A link without a project opens only the app.
  projectId = undefined;
  await view.press("Join team");
  expect(joins).toBe(2);
  expect(view.link("Open Prompt Studio")).toBe("pst://open");
});

test("a used-up, expired or reset link gives one message, signed in or not", async () => {
  let inspection = Response.json({ link: true, state: "canceled", providers: ["google"] }, { status: 401 });
  const view = await openPage({ [inspect]: () => inspection.clone() });
  const message = "This link no longer works. Ask for a new one.";
  expect(view.message()).toBe(message);
  expect(view.labels()).toEqual([]);
  for (const state of ["consumed", "expired", "canceled"]) {
    inspection = Response.json({ link: true, teamName: "Studio Team", inviter: "Alex Morgan", state });
    await view.open(`#${"b".repeat(43)}`);
    expect(view.message()).toBe(message);
    expect(view.title()).toBe("Team invitation");
  }
});

test("a team without a free seat says who can add one, and the same link works after that", async () => {
  const full = "This team has no free seat. Ask its owner to add one.";
  const team = { link: true, teamName: "Studio Team", state: "pending" };
  let answer = Response.json({ error: full }, { status: 402 });
  const view = await openPage({ [inspect]: () => Response.json(team), [accept]: () => answer });
  await view.press("Join team");
  expect(view.message()).toBe(full);
  answer = Response.json({ ...team, state: "joined" });
  await view.press("Join team");
  expect(view.title()).toBe("You are in Studio Team");
});
