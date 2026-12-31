import { afterAll, beforeAll, expect, test } from "bun:test";
import { createAuthorityFixture, deviceProfile } from "./authority.fixture";
import { addCloudRules, cloudRules } from "./cloud-rules";
import * as implementation from "./index";
import { createAuthenticationFixture } from "./manager-authentication.fixture";
import { TeamMembershipDenied } from "./teams";

const fixture = createAuthorityFixture(implementation);
const withoutAdditions = cloudRules();
beforeAll(() => fixture.initialize());
afterAll(async () => {
  addCloudRules(withoutAdditions);
  await fixture.close();
});

test("the rules of a deployment limit every way to invite, join and own a team", async () => {
  const authentication = createAuthenticationFixture(fixture.databaseUrl);
  const { auth, config } = authentication;
  const handler = implementation.createManagerHandler(auth, config.origin);
  const person = async () => {
    const { headers } = await authentication.login(crypto.randomUUID());
    const device = await auth.loginDevice(headers, deviceProfile());
    const send = async (path: string, body: unknown) => {
      const response = await handler(
        new Request(config.origin + path, {
          method: "POST",
          headers: { authorization: `Bearer ${device.token}`, "content-type": "application/json" },
          body: JSON.stringify(body),
        }),
      );
      return { status: response.status, body: await response.json() };
    };
    return { accountId: device.accountId, send };
  };

  let places = 2;
  const requirePlace = async () => {
    if (!places) throw new TeamMembershipDenied("This team is full");
    return places;
  };
  addCloudRules({
    ...withoutAdditions,
    placesToInvite: async () => places,
    requirePlaceToInvite: requirePlace,
    requirePlaceToJoin: async () => void (await requirePlace()),
    requirePlacesToOwn: async () => void (await requirePlace()),
  });
  try {
    const [alex, morgan, casey] = [await person(), await person(), await person()];
    const team = `/v1/teams/${(await alex.send("/v1/teams", { name: "Studio" })).body.accountId}`;
    const link = await alex.send(`${team}/invite-links`, {});
    expect(link).toMatchObject({ status: 201, body: { usesLeft: 2 } });
    const secret = new URL(link.body.url).hash.slice(1);
    expect((await morgan.send("/v1/team-invitations/accept", { secret })).status).toBe(200);
    const offer = await alex.send(`${team}/ownership`, { recipientUserId: morgan.accountId });
    const accept = () => morgan.send(`${team}/ownership/${offer.body.id}`, { decision: "accept" });

    places = 0;
    const full = { status: 403, body: { error: "This team is full" } };
    expect(await alex.send(`${team}/invite-links`, {})).toEqual(full);
    expect(await alex.send(`${team}/invite-codes`, {})).toEqual(full);
    expect(await alex.send(`${team}/invitations`, { email: "sam@fixture.test" })).toEqual(full);
    expect(await casey.send("/v1/team-invitations/accept", { secret })).toEqual(full);
    expect(await accept()).toEqual(full);

    // Nothing of the refused requests stayed, so the same link and offer work once there is a place.
    places = 1;
    expect((await casey.send("/v1/team-invitations/accept", { secret })).status).toBe(200);
    expect((await accept()).status).toBe(200);
  } finally {
    await authentication.close();
  }
}, 30_000);
