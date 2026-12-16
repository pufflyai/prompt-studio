import { expect, test } from "bun:test";
import { getDashboardScopedQueries } from "@/lib/scoped-queries";
import { createRuntimeCollections } from "@/lib/sync/collections";
import { getWorkbenchOperations } from "@/workbench/public/index";
import { getAutomationPreferences } from "./automation-preferences";

test("discarding an uncertain automation change releases the queued choice", async () => {
  const values: boolean[] = [];
  const server = Bun.serve({
    port: 0,
    async fetch(request) {
      if (request.method !== "PATCH") return new Response(null, { status: 404 });
      const { enabled } = (await request.json()) as { enabled: boolean };
      values.push(enabled);
      if (values.length === 1) return Response.json({ error: "Response lost" }, { status: 503 });
      return Response.json({
        id: "hourly",
        localId: "hourly",
        extensionId: "reports",
        extensionInstanceId: "instance",
        title: "Report",
        cron: "0 * * * *",
        commandId: "report",
        enabled,
      });
    },
  });
  const owner = createRuntimeCollections({ baseUrl: server.url.origin, token: "test-token" });
  const operations = getWorkbenchOperations(getDashboardScopedQueries(owner));
  const service = getAutomationPreferences(owner);
  const toggle = (enabled: boolean) =>
    service.update("project", { instanceId: "instance", automationId: "hourly", enabled }, () => {});
  try {
    const first = toggle(false);
    const next = toggle(true);
    await expect(first).rejects.toThrow("Response lost");
    expect(values).toEqual([false]);
    await expect(toggle(false)).rejects.toThrow("unconfirmed change");
    const [recovery] = operations.getSnapshot().recovery;
    expect(recovery?.status).toBe("unknown");
    operations.discard(recovery!.id);
    await next;
    expect(values).toEqual([false, true]);
    expect(operations.getSnapshot().pending).toHaveLength(0);
  } finally {
    await owner.dispose();
    await server.stop(true);
  }
});
