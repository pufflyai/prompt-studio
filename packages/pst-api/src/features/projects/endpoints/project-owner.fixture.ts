import { mkdir, readFile, realpath } from "node:fs/promises";
import { join } from "node:path";
import type { EndpointApp } from "../../../test-utils/test-with-app";

export type PeerTask =
  | { kind: "open"; path: string }
  | { kind: "claim-workspace"; path: string }
  | { kind: "delete"; projectId: string }
  | { kind: "bind"; path: string; projectId: string };

export const bindFolder = async (host: EndpointApp, path: string, projectId: string) => {
  const local = await host.deps.projectService.create({ name: "Local only" });
  const { environmentId } = await (await host.app.request("/v1/environment")).json();
  await mkdir(path);
  const bind = () =>
    host.app.request(`/v1/projects/${projectId}/environment-binding`, {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        environmentId,
        name: "Shared",
        initial_workspace: { provider_id: "pstdio.root", params: { path } },
      }),
    });
  const created = await bind();
  const binding = await created.json();
  const config = JSON.parse(await readFile(join(path, ".pstdio/config.json"), "utf8"));
  const retained = await host.deps.projectService.get(local.id);
  const retried = await bind();
  return {
    environmentId,
    path: await realpath(path),
    created: created.status,
    binding,
    config,
    retained,
    retried: retried.status,
    workspaceId: (await retried.json()).workspace.id,
  };
};

export const waitForClaimSignal = async (root: string, signal: "ready" | "start") => {
  const file = Bun.file(join(root, signal));
  const deadline = Date.now() + 15000;
  while (!(await file.exists())) {
    if (Date.now() > deadline) throw new Error(`Timed out waiting for workspace claim ${signal}`);
    await Bun.sleep(5);
  }
};
