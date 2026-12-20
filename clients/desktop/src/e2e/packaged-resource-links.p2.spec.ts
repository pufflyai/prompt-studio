import { dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { expect } from "@playwright/test";
import { defaultPageResourceCodec } from "pst-api-contracts/extension-kernel";
import { test } from "../testing/packaged-fixture";
import { allowPageClose } from "./lifecycle-actions";
import {
  createPackagedHome,
  disposePackagedApp,
  forwardPackagedLink,
  launchPackagedApp,
  type PackagedApp,
  removePackagedHome,
  waitForExit,
} from "./packaged-app-helpers";
import { createPackagedProject, openPackagedProject } from "./packaged-project-helpers";

const environment = {
  PSTDIO_DEFAULT_EXTENSIONS: JSON.stringify({
    defaultExtensions: [
      {
        source: dirname(fileURLToPath(import.meta.resolve("workbench-fixture/package.json"))),
        installName: "workbench-fixture",
        skipInstall: true,
      },
      {
        source: dirname(fileURLToPath(import.meta.resolve("session-browser/refs"))),
        installName: "pstdio-session-browser",
        skipInstall: true,
      },
    ],
  }),
};

const createSessionLink = async (app: PackagedApp, projectId: string) => {
  const id = await app.page.evaluate(async (project_id) => {
    const headers = {
      authorization: `Bearer ${localStorage.getItem("pstdio.browserSession")}`,
      "content-type": "application/json",
    };
    const workspaces = await fetch(`/v1/projects/${project_id}/workspaces`, { headers });
    if (!workspaces.ok) throw new Error(`Workspace lookup failed with ${workspaces.status}`);
    const [workspace] = (await workspaces.json()).items;
    const response = await fetch("/v1/sessions", {
      method: "POST",
      headers,
      body: JSON.stringify({
        project_id,
        workspace_id: workspace.id,
        agent: "pstdio.workbench-fixture.harness.fake",
        title: "Linked conversation",
      }),
    });
    if (!response.ok) throw new Error(`Session creation failed with ${response.status}`);
    return (await response.json()).id as string;
  }, projectId);
  expect(id).toBeTruthy();
  return {
    uri: `pst://extension-resource/session/${id}?extensionId=pstdio&projectId=${projectId}`,
    matches: (url: URL) =>
      url.pathname.startsWith(`/projects/${projectId}/`) &&
      defaultPageResourceCodec.fromUri(url.searchParams.get("resource") ?? "")?.id === id,
  };
};

test("startup and forwarded links open conversations through both pst and pstdio", async () => {
  test.setTimeout(90_000);
  const home = createPackagedHome();
  let app: PackagedApp | null = null;
  try {
    app = await launchPackagedApp(home, environment);
    const first = await createPackagedProject(app, "First");
    const second = await createPackagedProject(app, "Second");
    const cold = await createSessionLink(app, second.id);
    const warm = await createSessionLink(app, first.id);
    await openPackagedProject(app.page, first);
    await app.finishTrace();
    await allowPageClose(app.page, () => app!.page.evaluate(() => void window.promptStudioDesktop.quitApp()));
    await waitForExit(app.child);
    await app.browser.close();

    app = await launchPackagedApp(home, environment, cold.uri);
    await expect(app.page).toHaveURL(cold.matches);
    await forwardPackagedLink(home, warm.uri);
    await expect(app.page).toHaveURL(warm.matches);
    await forwardPackagedLink(home, cold.uri.replace("pst:", "pstdio:"));
    await expect(app.page).toHaveURL(cold.matches);
    expect(app.child.exitCode).toBeNull();
  } finally {
    await disposePackagedApp(app);
    await removePackagedHome(home);
  }
});
