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
  }) => Promise<void>,
) => {
  const runtime = globalThis as typeof globalThis & { __PSTDIO_CONFIG__?: { apiBaseUrl?: string }; window?: unknown };
  const previous = { config: runtime.__PSTDIO_CONFIG__, window: runtime.window, open: globalThis.open };
  const openings: ResourceRef[] = [];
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
        openings.push(...resources);
        return Response.json(
          resources.map((resource) =>
            resource.id === "deleted"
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
  const workbench = createWorkbench({ openHref: (href) => createDashboardHrefOpener(() => workbench)(href) });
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
    expect(openings).toEqual([
      { type: "ticket", id: "PS-8", extensionId: "pstdio.planner", projectId: targetProjectId },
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
    await expect(open(ticketUri("deleted"))).rejects.toThrow("The configured resource opener is unavailable.");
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
