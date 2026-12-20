import { expect, test } from "bun:test";
import { QueryClientProvider } from "@tanstack/react-query";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { getDashboardQueryClient } from "@/lib/query-client";
import { getDashboardAccountStatusQuery } from "@/lib/scoped-queries";
import { getRuntimeCollections } from "@/lib/sync/collections";
import { createWorkbenchStore } from "@/workbench/public/index";
import type { WorkbenchPanelRenderInput } from "@/workbench/public/react";
import { useCloudProjectChoice } from "./use-cloud-project-choice";
import { defaultProjectFolder } from "./use-cloud-project-folder";

const until = async (ready: () => boolean) => {
  const deadline = Date.now() + 2000;
  while (!ready()) {
    if (Date.now() >= deadline) throw new Error("Cloud choice did not settle");
    await new Promise<void>((resolve) => setImmediate(resolve));
  }
};

const id = "notes";
const account = { managerOrigin: "https://accounts.example.test", accountId: "alice" };

/** Mounts the Cloud project dialog's state against a fake host and records download request bodies. */
const mountChoice = async (
  presence: "cloud-only" | "downloaded" | "downloading",
  params?: Record<string, unknown>,
  downloadError?: string,
) => {
  const bodies: unknown[] = [];
  const server = Bun.serve({
    port: 0,
    async fetch(request) {
      const url = new URL(request.url);
      if (url.pathname === "/v1/account")
        return Response.json({
          login: { ...account, deviceId: "device" },
          features: { relay: true },
          cloudProjects: [id],
          cloudProjectsLoaded: true,
          signInRequired: false,
        });
      if (url.pathname.endsWith("/download")) {
        bodies.push(request.headers.get("content-type")?.includes("json") ? await request.json() : null);
        return Response.json({ projectId: id, presence: "downloading" });
      }
      if (url.pathname === "/v1/account/projects")
        return Response.json({
          account,
          membershipKnown: true,
          deletions: [],
          projects: [
            {
              id,
              name: "Team notes",
              online: true,
              presence,
              downloadError,
              actions: { download: presence !== "downloaded", removeLocal: false, deleteCloud: false },
            },
          ],
        });
      return Response.json({ state: "synced", offlineReady: true });
    },
  });
  const runtime = globalThis as typeof globalThis & {
    __PSTDIO_CONFIG__?: { apiBaseUrl: string };
    IS_REACT_ACT_ENVIRONMENT?: boolean;
  };
  const previous = runtime.__PSTDIO_CONFIG__;
  const previousAct = runtime.IS_REACT_ACT_ENVIRONMENT;
  runtime.__PSTDIO_CONFIG__ = { apiBaseUrl: server.url.origin };
  runtime.IS_REACT_ACT_ENVIRONMENT = true;
  const owner = getRuntimeCollections();
  if (presence === "downloaded")
    owner
      .getWriter("projects")!
      .upsert({ id, name: "Team notes", shorthand: "T", created_at: "2026-01-01", updated_at: "2026-01-01" });
  const client = getDashboardQueryClient(owner);
  let opened = 0;
  const store = createWorkbenchStore({ name: "cloud-folder-test", initialState: { active: true } });
  const input = {
    instance: {
      instanceId: "choice",
      resource: { id },
      title: "Team notes",
      ...(params && { pageContext: { page: { kind: "page", extensionId: "pstdio", id: "choice" }, params } }),
    },
    workbench: {
      activation: { store, isActive: () => true },
      overlays: { closeOverlay() {} },
      commands: {
        async executeCommand() {
          opened++;
        },
      },
    },
  } as unknown as WorkbenchPanelRenderInput;
  let latest: ReturnType<typeof useCloudProjectChoice> | undefined;
  const Probe = () => {
    latest = useCloudProjectChoice(input);
    return null;
  };
  await getDashboardAccountStatusQuery(owner).read();
  let renderer: ReactTestRenderer | undefined;
  await act(async () => {
    renderer = create(
      <QueryClientProvider client={client}>
        <Probe />
      </QueryClientProvider>,
    );
  });
  return {
    bodies,
    opened: () => opened,
    choice: () => latest!,
    async close() {
      await act(async () => renderer?.unmount());
      client.clear();
      await owner.dispose();
      server.stop(true);
      runtime.__PSTDIO_CONFIG__ = previous;
      runtime.IS_REACT_ACT_ENVIRONMENT = previousAct;
    },
  };
};

test("the default folder is ~/Projects/<name> without path separators", () => {
  expect(defaultProjectFolder("Team notes")).toBe("~/Projects/Team notes");
  expect(defaultProjectFolder("a/b: c")).toBe("~/Projects/a-b- c");
  expect(defaultProjectFolder("  ")).toBe("~/Projects/project");
});

test("Download sends the folder chosen for the project's files", async () => {
  const view = await mountChoice("cloud-only");
  try {
    await act(async () => until(() => view.choice().canDownload && view.choice().showFolder));
    expect(view.choice().folder).toBe("~/Projects/Team notes");
    await act(async () => view.choice().setFolder("/work/team-notes"));
    await act(async () => {
      view.choice().requestDownload();
      await until(() => view.bodies.length === 1);
    });
    expect(view.bodies).toEqual([{ folder: "/work/team-notes" }]);
  } finally {
    await view.close();
  }
});

test("a downloaded project without a folder here asks for one before it opens", async () => {
  const view = await mountChoice("downloaded", { chooseFolder: true });
  try {
    await act(async () => until(() => view.choice().canOpenInFolder));
    expect(view.choice()).toMatchObject({ needsFolder: true, showFolder: true, showDownload: false });
    // Without a folder on this device the project does not open on its own.
    expect(view.opened()).toBe(0);
    await act(async () => {
      view.choice().openInFolder();
      await until(() => view.bodies.length === 1);
    });
    expect(view.bodies).toEqual([{ folder: "~/Projects/Team notes" }]);
    expect(view.opened()).toBe(0);
  } finally {
    await view.close();
  }
});

test("a downloaded project opened for another reason still opens without asking", async () => {
  const view = await mountChoice("downloaded");
  try {
    await act(async () => until(() => view.opened() === 1));
    expect(view.choice().needsFolder).toBe(false);
    expect(view.bodies).toEqual([]);
  } finally {
    await view.close();
  }
});

test("Retry after a folder failure can choose another folder", async () => {
  const view = await mountChoice("downloading", undefined, "Prompt Studio could not prepare the project folder.");
  try {
    await act(async () => until(() => view.choice().canDownload && view.choice().showFolder));
    await act(async () => view.choice().setFolder(" /work/other "));
    await act(async () => {
      view.choice().requestDownload();
      await until(() => view.bodies.length === 1);
    });
    expect(view.bodies).toEqual([{ folder: "/work/other" }]);
  } finally {
    await view.close();
  }
});
