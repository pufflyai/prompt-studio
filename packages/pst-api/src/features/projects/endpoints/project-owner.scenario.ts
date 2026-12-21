import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import type { PeerTask } from "./project-owner.fixture";

// A second SQLite runtime must own a separate process home, including discovery,
// connection secrets and account files. Reopen that same home to release the folder.
const [root, result, input] = process.argv.slice(2);
if (!root || !result || !input) throw new Error("Missing peer fixture arguments");
const home = join(root, "peer");
await mkdir(home, { recursive: true });
process.env.PSTDIO_HOME = home;
const { openTestApp } = await import("../../../test-utils/create-test-app");
const { createMemoryConnectionSecretStore } = await import("../../extensions/connection-secret-store");
const { bindFolder, waitForClaimSignal } = await import("./project-owner.fixture");
const task: PeerTask = JSON.parse(input);
const host = await openTestApp({
  databasePath: join(home, "pstdio.db"),
  storageRoot: join(home, "storage"),
  connectionSecretStore: createMemoryConnectionSecretStore(),
});
try {
  await host.startupSettled;
  const expected = process.env.PSTDIO_EXPERIMENTAL_SQLITE === "1" ? "records" : "legacy";
  if (host.deps.extensionApiMode.storage !== expected) throw new Error("Unexpected peer provider");
  const run = async () => {
    if (task.kind === "bind") return bindFolder(host, task.path, task.projectId);
    if (task.kind === "claim-workspace") {
      const { ensureWorkspaceConfig } = await import("../../workspaces/workspace-config");
      const project = await host.deps.projectService.create({ name: "Other host" });
      const workspace = await host.deps.workspaceService.ensureDefault({
        project_id: project.id,
        root_path: task.path,
        name: "Other folder",
      });
      await Bun.write(join(root, "ready"), "ready");
      await waitForClaimSignal(root, "start");
      const [claim] = await Promise.allSettled([
        ensureWorkspaceConfig(task.path, task.path, workspace.id, project.id, host.deps),
      ]);
      return { status: claim!.status, project_id: project.id, workspace_id: workspace.id };
    }
    if (task.kind === "delete") {
      const response = await host.app.request(`/v1/projects/${task.projectId}`, { method: "DELETE" });
      return { status: response.status };
    }
    const response = await host.app.request("/v1/projects", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ initial_workspace: { provider_id: "pstdio.root", params: { path: task.path } } }),
    });
    return { status: response.status, id: (await response.json()).id };
  };
  await Bun.write(result, JSON.stringify(await run()));
} finally {
  await host.close();
}
