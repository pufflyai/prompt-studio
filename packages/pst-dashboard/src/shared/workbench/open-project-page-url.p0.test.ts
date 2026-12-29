import { expect, test } from "bun:test";
import type { ResourceRef } from "@pstdio/sdk/extensions";
import { selectDashboardProject } from "@/shared/app/project-context";
import { createWorkbenchWebviewHostCapabilities } from "@/workbench/extension-host/bridge/webview-host-capabilities";
import { createWorkbench } from "@/workbench/public/index";
import { createDashboardHrefOpener } from "./open-project-page-url";

const sourceProjectId = "supervisor-project";
const targetProjectId = "planner-project";
const ticketPage = { kind: "page" as const, extensionId: "pstdio.planner", id: "ticket" };
const ticketUri = (id: string, projectId = targetProjectId) =>
  `pst://extension-resource/ticket/${id}?extensionId=pstdio.planner&projectId=${projectId}`;
const ticketPath = (id: string) =>
  `/projects/${targetProjectId}/extensions/pstdio.planner/ticket?resource=${encodeURIComponent(ticketUri(id))}`;

const withDashboard = async (
  run: (input: {
    open: (href: string) => Promise<unknown>;
    assigned: string[];
    external: string[];
    openings: ResourceRef[];
    workbench: ReturnType<typeof createWorkbench>;
    hold: (id?: string) => () => void;
  }) => Promise<void>,
) => {
  const runtime = globalThis as typeof globalThis & { __PSTDIO_CONFIG__?: { apiBaseUrl?: string }; window?: unknown };
  const previous = { config: runtime.__PSTDIO_CONFIG__, window: runtime.window, open: globalThis.open };
  const openings: ResourceRef[] = [];
  const gates = new Map<string | undefined, Promise<void>>();
  const server = Bun.serve({
    port: 0,
    async fetch(request) {
      const { pathname } = new URL(request.url);
      if (pathname === `/v1/projects/${targetProjectId}`)
        return Response.json({ id: targetProjectId, name: "Planner" });
      if (pathname === `/v1/projects/${targetProjectId}/extensions/ui`)
        return Response.json({
          pages: [{ id: "pstdio.planner:ticket", localId: "ticket", extensionId: "pstdio.planner", path: "ticket" }],
        });
      if (pathname === `/v1/projects/${targetProjectId}/resource-openings`) {
        const { resources } = (await request.json()) as { resources: ResourceRef[] };
        await (gates.get(resources[0]?.id) ?? gates.get(undefined));
        openings.push(...resources);
        // Like the runtime, a deleted resource has no entry; one without an opener has no target.
        return Response.json(
          resources
            .filter((resource) => resource.id !== "deleted")
            .map((resource) =>
              resource.id === "no-opener"
                ? { resource }
                : { resource, target: { kind: "page", page: ticketPage, resource } },
            ),
        );
      }
      return new Response("Not found", { status: 404 });
    },
  });
  const assigned: string[] = [];
  const external: string[] = [];
  runtime.__PSTDIO_CONFIG__ = { apiBaseUrl: server.url.origin };
  Reflect.set(globalThis, "window", {
    location: { origin: "http://local", assign: (href: string) => assigned.push(href) },
  });
  globalThis.open = ((href: string) => {
    external.push(href);
    return null;
  }) as typeof globalThis.open;
  const workbench = createWorkbench({
    openHref: (href, context) => createDashboardHrefOpener(() => workbench)(href, context),
  });
  selectDashboardProject(workbench, { id: sourceProjectId, name: "Supervisor" });
  workbench.pageLocations.setProject(sourceProjectId);
  // Extension views reach the host through the webview bridge, as Supervisor Activity does.
  const capabilities = createWorkbenchWebviewHostCapabilities({ workbench, extensionId: "pstdio.agents" });
  try {
    await run({
      open: async (href) => capabilities["navigation.open"]!({ target: { kind: "href", href } }),
      assigned,
      external,
      openings,
      workbench,
      hold: (id) => {
        const held = Promise.withResolvers<void>();
        gates.set(id, held.promise);
        return () => {
          gates.delete(id);
          held.resolve();
        };
      },
    });
  } finally {
    await workbench.dispose();
    runtime.__PSTDIO_CONFIG__ = previous.config;
    Reflect.set(globalThis, "window", previous.window);
    globalThis.open = previous.open;
    await server.stop(true);
  }
};

test("a ticket link to another project from an extension view opens that project in the app", async () => {
  await withDashboard(async ({ open, assigned, external, openings }) => {
    await open(ticketPath("PS-7"));
    // A full navigation selects the target project, and Back returns to the source view.
    expect(assigned).toEqual([ticketPath("PS-7")]);

    await open(ticketUri("PS-8"));
    // The page link's ticket is checked first, then the resource link resolves its opener.
    expect(openings.map(({ id, projectId }) => ({ id, projectId }))).toEqual([
      { id: "PS-7", projectId: targetProjectId },
      { id: "PS-8", projectId: targetProjectId },
    ]);
    const opened = new URL(assigned[1]!, "http://local");
    expect(opened.pathname).toBe(`/projects/${targetProjectId}/extensions/pstdio.planner/ticket`);
    expect(opened.searchParams.get("resource")).toContain("/ticket/PS-8");

    await open("https://example.com/docs");
    expect(external).toEqual(["https://example.com/docs"]);
  });
});

test("unavailable and malformed Prompt Studio links fail with a clear message and do not navigate", async () => {
  await withDashboard(async ({ open, assigned, external }) => {
    const deleted = "The linked resource is unavailable. It may have been deleted.";
    await expect(open(ticketUri("deleted"))).rejects.toThrow(deleted);
    // Planner's own dashboard URL for a deleted ticket fails here, before leaving the source project.
    await expect(open(ticketPath("deleted"))).rejects.toThrow(deleted);
    await expect(open(ticketUri("no-opener"))).rejects.toThrow("The configured resource opener is unavailable.");
    // Repeated identity keys could name two projects; the parser would keep only the first.
    for (const projectId of [targetProjectId, sourceProjectId]) {
      const ambiguous = `/projects/${projectId}/extensions/pstdio.planner/ticket?resource=${encodeURIComponent(`${ticketUri("PS-7", projectId)}&projectId=third-project`)}`;
      await expect(open(ambiguous)).rejects.toThrow("This link's resource is malformed.");
    }
    await expect(open(`/projects/${targetProjectId}/extensions/pstdio.planner/missing-page`)).rejects.toThrow(
      "This page or document link is unavailable in its project.",
    );
    const foreign = `/projects/${targetProjectId}/extensions/pstdio.planner/ticket?resource=${encodeURIComponent(ticketUri("PS-7", "third-project"))}`;
    await expect(open(foreign)).rejects.toThrow("This link names a resource from a different project.");
    await expect(open("/projects/%ZZ/extensions/pstdio.planner/ticket")).rejects.toThrow(
      "This page link is malformed.",
    );
    await expect(open("pst://extension-resource/ticket")).rejects.toThrow(
      "This Prompt Studio resource link is invalid.",
    );
    await expect(open("javascript:alert(1)")).rejects.toThrow("Invalid parameters for navigation.open.");
    expect(assigned).toEqual([]);
    expect(external).toEqual([]);
  });
});

test("a newer navigation in the source project cancels a pending link to another project", async () => {
  await withDashboard(async ({ open, assigned, workbench, hold }) => {
    for (const href of [ticketPath("PS-7"), ticketUri("PS-8")]) {
      const release = hold();
      const pending = open(href);
      await Bun.sleep(20);
      await workbench.navigation.openTarget({ kind: "href", href: "https://example.com/newer" });
      release();
      await pending;
    }
    expect(assigned).toEqual([]);
  });
});

test("the latest of two overlapping links to another project wins, whichever lookup finishes first", async () => {
  await withDashboard(async ({ open, assigned, hold }) => {
    for (const order of [
      ["PS-7", "PS-8"],
      ["PS-8", "PS-7"],
    ]) {
      assigned.length = 0;
      const release = { "PS-7": hold("PS-7"), "PS-8": hold("PS-8") };
      const first = open(ticketPath("PS-7"));
      await Bun.sleep(20);
      const latest = open(ticketPath("PS-8"));
      await Bun.sleep(20);
      for (const id of order) {
        release[id as keyof typeof release]();
        await Bun.sleep(20);
      }
      await Promise.all([first, latest]);
      expect(assigned).toEqual([ticketPath("PS-8")]);
    }
  });
});

test("a link to a section of a page in the same project opens that section", async () => {
  await withDashboard(async ({ open, workbench }) => {
    const page = { kind: "page" as const, extensionId: "pstdio.agents", id: "agents" };
    workbench.modes.registerMode({ id: "project", activate: () => undefined });
    workbench.views.registerView({ id: "agents", title: "Agents", body: { kind: "react", render: () => null } });
    workbench.pages.registerPage({
      id: "agents",
      ref: page,
      path: "agents",
      modeId: "project",
      main: { kind: "view", view: { kind: "view", id: "agents" }, cardinality: "one", presentation: "page" },
      slots: [],
    });
    await open(`/projects/${sourceProjectId}/extensions/pstdio.agents/agents?tab=runs`);
    expect(workbench.pages.store.getState().location).toMatchObject({ page, tab: "runs" });
  });
});

test("older resource links open in the app with the same project and validation", async () => {
  await withDashboard(async ({ open, assigned, external, openings }) => {
    const uri = ticketUri("PS-9").replace(/^pst:/, "pstdio:");
    await open(uri);
    expect(openings.map(({ id, projectId }) => ({ id, projectId }))).toEqual([
      { id: "PS-9", projectId: targetProjectId },
    ]);
    await expect(open(`${uri}&projectId=other`)).rejects.toThrow("This Prompt Studio resource link is invalid.");
    expect(assigned).toHaveLength(1);
    expect(external).toEqual([]);
  });
});
