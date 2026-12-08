import { expect, test } from "bun:test";
import { getCollection, getWriter } from "@/lib/sync/collections";
import { selectDashboardProject } from "@/shared/app/project-context";
import { publishExtensionEventReset } from "@/shared/extensions/extension-webview-broadcast";
import { createProjectSetupRequests } from "@/shared/projects/project-setup-requests";
import { createWorkbench } from "@/workbench/public/index";
import { registerProjectOpening } from "./project-opening";

const until = async (ready: () => boolean) => {
  const deadline = Date.now() + 2000;
  while (!ready()) {
    if (Date.now() >= deadline) throw new Error("Project opening did not settle");
    await new Promise<void>((resolve) => setTimeout(resolve, 5));
  }
};

// Selecting a project by URL or the saved selection does not pass the project picker.
test.each([
  [true, []],
  [false, ["POST /v1/projects/cloud-copy/open"]],
])("a Cloud copy without a folder asks where its files go (dialog opened %p)", async (dialogOpened, opened) => {
  const requests: string[] = [];
  const server = Bun.serve({
    port: 0,
    fetch(request) {
      requests.push(`${request.method} ${new URL(request.url).pathname}`);
      if (request.method === "GET") return Response.json({ state: "synced", offlineReady: true });
      return Response.json({ id: "workspace", root_path: "/managed", providerState: "ready" });
    },
  });
  const runtime = globalThis as typeof globalThis & { __PSTDIO_CONFIG__?: { apiBaseUrl: string } };
  const previous = runtime.__PSTDIO_CONFIG__;
  runtime.__PSTDIO_CONFIG__ = { apiBaseUrl: server.url.origin };
  const core = createWorkbench();
  const asked: string[] = [];
  let opening: ReturnType<typeof registerProjectOpening> | undefined;
  try {
    getCollection("workspaces");
    getWriter("workspaces")?.truncateAndWrite([]);
    selectDashboardProject(core, { id: "cloud-copy", name: "Cloud copy" });
    opening = registerProjectOpening(core, createProjectSetupRequests(), async (id) => {
      asked.push(id);
      return dialogOpened;
    });
    await until(() => asked.length === 1 && (dialogOpened || requests.some((line) => line.startsWith("POST"))));
    // Without the dialog the project opened in a managed folder, as before.
    if (!dialogOpened)
      getWriter("workspaces")?.truncateAndWrite([
        { id: "workspace", project_id: "cloud-copy", is_default: true, root_path: "/managed" },
      ]);
    // Later account events do not ask again.
    publishExtensionEventReset({});
    await new Promise<void>((resolve) => setTimeout(resolve, 50));
    expect(asked).toEqual(["cloud-copy"]);
    expect(requests.filter((line) => line.startsWith("POST"))).toEqual(opened);
  } finally {
    opening?.dispose();
    getWriter("workspaces")?.truncateAndWrite([]);
    if (previous) runtime.__PSTDIO_CONFIG__ = previous;
    else delete runtime.__PSTDIO_CONFIG__;
    server.stop(true);
  }
});
