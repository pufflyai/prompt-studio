import { afterAll, beforeAll, expect, test } from "bun:test";
import { eq } from "drizzle-orm";
import { createAuthorityFixture, deviceProfile } from "./authority.fixture";
import * as implementation from "./index";
import { createAuthenticationFixture } from "./manager-authentication.fixture";
import { teamInvitations } from "./schema";

const fixture = createAuthorityFixture(implementation);
beforeAll(() => fixture.initialize());
afterAll(() => fixture.close());

const gone = "This link no longer works. Ask for a new one.";

const open = () => {
  const authentication = createAuthenticationFixture(fixture.databaseUrl);
  const { auth, config } = authentication;
  const handler = implementation.createManagerHandler(auth, config.origin);
  const send = async (path: string, headers: Record<string, string>, body?: unknown) => {
    const response = await handler(
      new Request(config.origin + path, {
        method: body === undefined ? "GET" : "POST",
        headers: { ...headers, "content-type": "application/json" },
        body: body === undefined ? undefined : JSON.stringify(body),
      }),
    );
    return { status: response.status, body: await response.json() };
  };
  const person = async (email?: string) => {
    const login = await authentication.login(crypto.randomUUID(), email);
    const device = await auth.loginDevice(login.headers, deviceProfile());
    return {
      accountId: device.accountId,
      app: (path: string, body?: unknown) => send(path, { authorization: `Bearer ${device.token}` }, body),
      page: (action: "inspect" | "accept", secret: string) =>
        send(
          `/v1/team-invitation/${action}`,
          { ...Object.fromEntries(login.headers), origin: config.origin },
          { secret },
        ),
    };
  };
  type Person = Awaited<ReturnType<typeof person>>;
  const createTeam = async (owner: Person, projects: string[], membersOpenAllProjects = true) => {
    const { accountId } = (await owner.app("/v1/teams", { name: "Studio Team", membersOpenAllProjects })).body;
    await fixture.owner().setFeature({ accountId, feature: "relay", enabled: true });
    for (const project of projects)
      expect((await owner.app(`/v1/workbenches/${project}?accountId=${accountId}`, {})).status).toBe(200);
    return accountId as string;
  };
  return {
    ...authentication,
    person,
    createTeam,
    signedOut: (secret: string) =>
      send("/v1/team-invitation/inspect", { origin: config.origin }, { secret }).then(({ status, body }) => {
        expect(status).toBe(401);
        return body;
      }),
    link: async (owner: Person, team: string, input: unknown = {}) => {
      const { status, body } = await owner.app(`/v1/teams/${team}/invite-links`, input);
      expect(status).toBe(201);
      const url = new URL(body.url);
      expect(url.origin + url.pathname).toBe(`${config.origin}/v1/team-invitation`);
      return { ...body, secret: url.hash.slice(1) } as {
        id: string;
        expiresAt: string;
        usesLeft: number;
        secret: string;
      };
    },
    join: ({ app }: Person, secret: string) => app("/v1/team-invitations/accept", { secret }),
    projects: async ({ app }: Person, team: string) => (await app(`/v1/workbenches?accountId=${team}`)).body,
    usesLeft: async (id: string) => {
      const [row] = await authentication.connection.db.select().from(teamInvitations).where(eq(teamInvitations.id, id));
      return row.usesLeft;
    },
  };
};

test("one link joins several people to a team and all its projects, and to no other team", async () => {
  const { person, createTeam, link, join, projects, usesLeft, signedOut, close } = open();
  try {
    const alex = await person();
    const [morgan, casey, outsider] = [await person("morgan@fixture.test"), await person(), await person()];
    const studio = await createTeam(alex, ["product-launch", "website"]);
    const hiring = await createTeam(alex, ["candidates"]);
    const invite = await link(alex, studio, { workbenchId: "product-launch" });
    expect(invite.usesLeft).toBe(10);
    const days = (new Date(invite.expiresAt).getTime() - Date.now()) / (24 * 60 * 60 * 1000);
    expect(Math.round(days)).toBe(7);
    // A link is not a code for one person, so the lists of an installed app do not change.
    expect((await alex.app(`/v1/teams/${studio}/invite-codes`)).body).toEqual([]);
    expect((await alex.app(`/v1/teams/${studio}/invitations`)).body).toEqual([]);

    expect(await signedOut(invite.secret)).toMatchObject({
      link: true,
      teamName: "Studio Team",
      providers: ["google"],
    });
    const before = await morgan.page("inspect", invite.secret);
    expect(before.body).toMatchObject({ state: "pending", signedInAs: "morgan@fixture.test", opensAllProjects: true });
    expect(before.body.projectId).toBeUndefined();
    const joined = await morgan.page("accept", invite.secret);
    expect(joined.body).toMatchObject({ state: "joined", accountId: studio, projectId: "product-launch" });
    // The same person again uses no other place, whether the request repeats or comes from the app.
    expect((await join(morgan, invite.secret)).body).toEqual({ state: "joined", accountId: studio });
    expect(await usesLeft(invite.id)).toBe(9);
    expect((await join(casey, invite.secret)).status).toBe(200);
    expect(await usesLeft(invite.id)).toBe(8);

    expect((await projects(morgan, studio)).map(({ workbenchId }: { workbenchId: string }) => workbenchId)).toEqual([
      "product-launch",
      "website",
    ]);
    expect((await morgan.app(`/v1/workbenches?accountId=${hiring}`)).status).not.toBe(200);
    expect((await morgan.app(`/v1/workbenches/candidates/keys?accountId=${hiring}`)).status).not.toBe(200);

    expect((await morgan.app(`/v1/teams/${studio}/invite-links`, {})).status).toBe(403);
    expect((await outsider.app(`/v1/teams/${studio}/invite-links`, {})).status).not.toBe(201);
    expect((await alex.app(`/v1/teams/${studio}/invite-links`, { workbenchId: "candidates" })).status).toBe(409);
  } finally {
    await close();
  }
});

test("only one of two people gets the last place", async () => {
  const { person, createTeam, link, join, signedOut, usesLeft, connection, close } = open();
  try {
    const alex = await person();
    const team = await createTeam(alex, []);
    const invite = await link(alex, team);
    await connection.db.update(teamInvitations).set({ usesLeft: 1 }).where(eq(teamInvitations.id, invite.id));
    const people = [await person(), await person(), await person()];
    const answers = await Promise.all(people.map((each) => join(each, invite.secret)));
    expect(answers.map(({ status }) => status).sort()).toEqual([200, 403, 403]);
    expect(answers.find(({ status }) => status === 403)?.body).toEqual({ error: gone });
    expect(await usesLeft(invite.id)).toBe(0);
    expect((await alex.app(`/v1/teams/${team}/members`)).body).toHaveLength(2);
    expect(await signedOut(invite.secret)).toEqual(
      expect.objectContaining({ link: true, state: "canceled", providers: ["google"] }),
    );
    // The person who joined can still use the link to get back to the project.
    const winner = people[answers.findIndex(({ status }) => status === 200)];
    expect((await join(winner, invite.secret)).status).toBe(200);
  } finally {
    await close();
  }
});

test("a new link leaves earlier ones working, and a reset stops them all but no code", async () => {
  const { person, createTeam, link, join, close } = open();
  try {
    const alex = await person();
    const [morgan, casey] = [await person(), await person()];
    const team = await createTeam(alex, []);
    const first = await link(alex, team);
    const second = await link(alex, team);
    const { code } = (await alex.app(`/v1/teams/${team}/invite-codes`, {})).body;
    expect((await join(morgan, first.secret)).status).toBe(200);
    const fresh = await link(alex, team, { reset: true });
    for (const { secret } of [first, second])
      expect(await join(casey, secret)).toEqual({ status: 403, body: { error: gone } });
    expect((await join(casey, code)).status).toBe(200);
    expect((await join(await person(), fresh.secret)).status).toBe(200);
  } finally {
    await close();
  }
});

test("a removed person loses every project, and nobody can use the links from before the removal", async () => {
  const { person, createTeam, link, join, close } = open();
  try {
    const alex = await person();
    const [morgan, casey] = [await person(), await person()];
    const team = await createTeam(alex, ["product-launch"]);
    const invite = await link(alex, team);
    expect((await join(morgan, invite.secret)).status).toBe(200);
    expect((await alex.app(`/v1/teams/${team}/members/${morgan.accountId}/remove`, {})).status).toBe(200);
    expect((await morgan.app(`/v1/workbenches?accountId=${team}`)).status).not.toBe(200);
    // Morgan could otherwise come back with the link under another account.
    for (const each of [morgan, casey]) expect((await join(each, invite.secret)).status).toBe(403);
    expect((await join(morgan, (await link(alex, team)).secret)).status).toBe(200);
  } finally {
    await close();
  }
});

test("someone who leaves does not stop the link for the others", async () => {
  const { person, createTeam, link, join, close } = open();
  try {
    const alex = await person();
    const [morgan, casey] = [await person(), await person()];
    const team = await createTeam(alex, []);
    const invite = await link(alex, team);
    expect((await join(morgan, invite.secret)).status).toBe(200);
    expect((await morgan.app(`/v1/teams/${team}/leave`, {})).status).toBe(200);
    expect((await join(casey, invite.secret)).status).toBe(200);
    expect((await join(morgan, invite.secret)).status).toBe(403);
  } finally {
    await close();
  }
});

test("a link that no longer works says nothing about its team", async () => {
  const { person, createTeam, link, signedOut, connection, close } = open();
  try {
    const alex = await person();
    const outsider = await person();
    const team = await createTeam(alex, []);
    const expired = await link(alex, team);
    await connection.db
      .update(teamInvitations)
      .set({ expiresAt: new Date(Date.now() - 1000) })
      .where(eq(teamInvitations.id, expired.id));
    const canceled = await link(alex, team);
    const expectNoDetails = async (dead: string) => {
      const before = await signedOut(dead);
      expect(before).toEqual({ error: "Sign in first", link: true, state: "canceled", providers: ["google"] });
      const { body } = await outsider.page("inspect", dead);
      expect(body.link).toBe(true);
      expect(JSON.stringify(body)).not.toContain("Studio Team");
      expect(body.inviter).toBeUndefined();
    };
    // A reset cancels the expired link too, so read that one first.
    await expectNoDetails(expired.secret);
    await link(alex, team, { reset: true });
    await expectNoDetails(canceled.secret);
  } finally {
    await close();
  }
});

test("a link to a team with separate project access opens no project", async () => {
  const { person, createTeam, link, projects, close } = open();
  try {
    const alex = await person();
    const morgan = await person();
    const team = await createTeam(alex, ["product-launch"], false);
    const { secret } = await link(alex, team, { workbenchId: "product-launch" });
    const joined = await morgan.page("accept", secret);
    expect(joined.body).toMatchObject({ state: "joined", opensAllProjects: false });
    expect(joined.body.projectId).toBeUndefined();
    expect(await projects(morgan, team)).toEqual([]);
  } finally {
    await close();
  }
});
