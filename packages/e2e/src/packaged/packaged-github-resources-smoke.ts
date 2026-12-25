import { expect } from "bun:test";
import { createClient } from "@pstdio/sdk/client";
import type { ResourceRef } from "@pstdio/sdk/extensions";

export const expectGithubResources = async (input: {
  baseUrl: string;
  projectId: string;
  headers: Record<string, string>;
}) => {
  const execute = async <T>(owner: string, command: string, params: object) => {
    const response = await fetch(
      `${input.baseUrl}/v1/projects/${input.projectId}/extensions/commands/pstdio.${owner}.command.${command}/execute`,
      {
        method: "POST",
        headers: { ...input.headers, "content-type": "application/json" },
        body: JSON.stringify({ params }),
      },
    );
    expect(response.status, response.ok ? undefined : await response.text()).toBe(200);
    const result = (await response.json()) as { outcome: { ok: boolean; value: T } };
    expect(
      result.outcome.ok,
      result.outcome.ok ? undefined : `${owner}.${command} ${JSON.stringify(result.outcome)}`,
    ).toBe(true);
    return result.outcome.value;
  };
  const pr = await execute<ResourceRef>("github", "pull-requests.import", {
    url: "https://github.com/Acme/Tools/pull/12/files",
  });
  expect(pr).toMatchObject({
    type: "pull-request",
    extensionId: "pstdio.github",
    projectId: input.projectId,
    id: "https://github.com/acme/tools/pull/12",
  });
  expect(await execute("github", "pull-requests.import", { url: pr.id })).toEqual(pr);
  const run = await execute<ResourceRef>("github", "ci-runs.import", {
    url: "https://github.com/Acme/Tools/actions/runs/42/job/73",
  });
  expect(run).toMatchObject({
    type: "ci-run",
    extensionId: "pstdio.github",
    projectId: input.projectId,
    id: "https://github.com/acme/tools/actions/runs/42",
  });
  expect(await execute("github", "ci-runs.resolve", { resources: [run] })).toMatchObject([
    { resource: run, target: { kind: "href", href: run.id } },
  ]);
  const ticket = await execute<{ id: string }>("planner", "create-ticket", { title: "Linked PR" });
  const source: ResourceRef = { type: "ticket", id: ticket.id, extensionId: "pstdio.planner" };
  const client = createClient({
    baseUrl: input.baseUrl,
    token: input.headers.authorization!.slice("Bearer ".length),
  });

  const session = await client.sessions.create(input.projectId, {
    title: "Linked work",
    agent: "pstdio.workbench-fixture.harness.fake",
  });
  const conversation = { type: "session", id: session.id, extensionId: "pstdio" };
  for (const from of [source, conversation]) await execute("github", "link", { url: pr.id, from });
  await execute("github", "link", { url: run.id, from: conversation });
  const peers = await client.resources.queryAnchors(input.projectId, { resource: conversation });
  expect(peers.items.map((edge) => edge.target.id).sort()).toEqual([run.id, pr.id]);
  const openings = await client.projects.resolveResourceOpenings(
    input.projectId,
    peers.items.map((edge) => edge.target),
    { includeWeb: true },
  );
  expect(openings).toHaveLength(2);
  for (const entry of openings) expect(entry.target).toEqual({ kind: "href", href: entry.resource.id });
  await execute("github", "link", { url: run.id, from: pr });
  expect((await client.resources.queryAnchors(input.projectId, { resource: pr })).items).toContainEqual(
    expect.objectContaining({ target: expect.objectContaining({ id: run.id, role: "context" }) }),
  );
  const page = await client.resources.queryAnchors(input.projectId, { resource: source });
  expect(page.items).toContainEqual(
    expect.objectContaining({ target: expect.objectContaining({ id: pr.id, role: "context" }) }),
  );
  const resolved = await execute<{ resource: ResourceRef; target?: unknown }[]>("github", "pull-requests.resolve", {
    resources: [pr],
  });
  expect(resolved[0]).toMatchObject({ resource: pr, target: { kind: "href", href: pr.id } });
  await client.resources.removeAnchors(input.projectId, source, [pr]);
  expect((await client.resources.queryAnchors(input.projectId, { resource: source })).items).toEqual([]);
  expect(await execute("github", "pull-requests.import", { url: pr.id })).toEqual(pr);
};
