import { expect } from "bun:test";
import type { ProjectMoveJob } from "pst-sync-contracts";
import { type createAuthorityFixture, deviceProfile, provisionAccount } from "./authority.fixture";
import * as implementation from "./index";
import { authenticationConfig } from "./manager-authentication.fixture";

export const relayToken = "disposable-relay-deletion-credential-fixture";
export const moves = "/internal/v1/project-moves";

export const openProjectMoves = (fixture: ReturnType<typeof createAuthorityFixture>) => {
  const config = { ...authenticationConfig(fixture.databaseUrl), projectDeletionRelayToken: relayToken };
  const owner = fixture.owner();
  const manager = implementation.createManagerAuthentication(config);
  const handle = implementation.createManagerHandler(manager, config.origin);
  const send = async (path: string, token: string, body?: unknown) => {
    const response = await handle(
      new Request(config.origin + path, {
        method: body === undefined ? "GET" : "POST",
        headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      }),
    );
    return { status: response.status, body: await response.json() };
  };
  const ask = (token: string, project: string, place?: string) =>
    send(`/v1/workbenches/${project}/move${place ? `?accountId=${place}` : ""}`, token, {});
  const job = async (project: string) => {
    const jobs: ProjectMoveJob[] = (await send(moves, relayToken)).body;
    return jobs.find(({ workbenchId }) => workbenchId === project);
  };
  const step = async (operationId: string, name: "start" | "finish") =>
    (await send(moves, relayToken, { operationId, step: name })).body.accepted;
  /** Asks for a move and does the relay's part of it. */
  const move = async (token: string, project: string, place?: string) => {
    const answer = await ask(token, project, place);
    if (answer.status !== 202) return answer;
    const { operationId } = (await job(project))!;
    expect(await step(operationId, "start")).toBe(true);
    expect(await step(operationId, "finish")).toBe(true);
    return ask(token, project, place);
  };
  const createTeam = async (token: string, membersOpenAllProjects = true) => {
    const { accountId } = (await send("/v1/teams", token, { name: "Studio", membersOpenAllProjects })).body;
    await owner.setFeature({ accountId, feature: "relay", enabled: true });
    return accountId as string;
  };
  const join = async (ownerToken: string, team: string) => {
    const personal = await provisionAccount(owner);
    const device = await owner.registerDevice({ accountId: personal, ...deviceProfile() });
    const { code } = (await send(`/v1/teams/${team}/invite-codes`, ownerToken, {})).body;
    await manager.devices.acceptInvitation(device.token, code);
    return { ...device, accountId: personal };
  };
  return {
    owner,
    manager,
    send,
    ask,
    job,
    step,
    move,
    createTeam,
    join,
    close: () => Promise.all([owner.close(), manager.close()]),
  };
};
