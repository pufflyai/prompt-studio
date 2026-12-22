import { afterEach, describe, expect, test } from "bun:test";
import { recordsExtensionApi } from "pst-api-contracts/extension-host";
import { createSqliteCoreServices, openSqliteDatabase } from "pst-db/sqlite";
import { createDeviceAutomationRoutes } from "../device-automation-routes";
import type { DeviceAutomation } from "../device-automations";
import { createLatestScheduleJournal } from "./latest-schedule-journal";

const connections: ReturnType<typeof openSqliteDatabase>[] = [];
afterEach(() => {
  for (const connection of connections.splice(0)) connection.close();
});
const setup = () => {
  const connection = openSqliteDatabase({ home: ":memory:", experimental: true });
  connections.push(connection);
  const services = createSqliteCoreServices(connection.db);
  services.projects.create({ id: "project-a", name: "Project" });
  const journal = () =>
    createLatestScheduleJournal({
      projectId: "project-a",
      cursors: services.schedules,
      identity: async (id) => ({ recordId: id, scheduleId: id }),
    });
  return { cursors: services.schedules, journal };
};
const definition: DeviceAutomation = {
  scheduleId: "example.daily",
  deviceId: "device-a",
  enabled: true,
  startsAt: "2020-01-01T00:00:00.000Z",
};

describe("latest device schedule occurrence", () => {
  test("preserves a completed or failed daily status across ticks without another occurrence", async () => {
    for (const status of ["completed", "failed"] as const) {
      const { cursors, journal } = setup();
      const id = await journal().claim(definition, "0 12 * * *", new Date("2026-12-10T12:00:00Z"));
      await journal().finish(id, status);
      // A new journal represents first admission after the host restarts at 12:01.
      await journal().skipThrough(definition, "0 12 * * *", new Date("2026-12-10T12:01:00Z"));
      expect(cursors.get("project-a", definition.scheduleId)).toMatchObject({
        occurrence: "2026-12-10T12:00:00.000Z",
        status,
      });
      expect(await journal().claim(definition, "0 12 * * *", new Date("2026-12-10T12:00:00Z"))).toBeNull();
      expect(await journal().claim(definition, "0 12 * * *", new Date("2026-12-10T12:01:00Z"))).toBeNull();
      await journal().skipThrough(definition, "0 12 * * *", new Date("2026-12-11T11:59:00Z"));
      expect(cursors.get("project-a", definition.scheduleId)).toMatchObject({
        occurrence: "2026-12-10T12:00:00.000Z",
        status,
      });
      expect(cursors.list("project-a")).toHaveLength(1);
      expect(await journal().claim(definition, "0 12 * * *", new Date("2026-12-11T12:00:00Z"))).not.toBeNull();
    }
  });

  test("a late startup skips the latest actual daily occurrence", async () => {
    const { cursors, journal } = setup();
    await journal().skipThrough(definition, "0 12 * * *", new Date("2026-12-10T12:01:00Z"));
    expect(cursors.get("project-a", definition.scheduleId)).toMatchObject({
      occurrence: "2026-12-10T12:00:00.000Z",
      status: "skipped",
    });
  });
  test("retains one latest occurrence, refuses duplicate dispatch and guards late completion", async () => {
    const { cursors, journal } = setup();
    const first = await journal().claim(definition, "* * * * *", new Date("2026-12-10T12:00:00Z"));
    expect(first).not.toBeNull();
    expect(await journal().claim(definition, "* * * * *", new Date("2026-12-10T12:00:00Z"))).toBeNull();
    const second = await journal().claim(definition, "* * * * *", new Date("2026-12-10T12:01:00Z"));
    await journal().finish(first, "failed");
    expect(cursors.get("project-a", definition.scheduleId)).toMatchObject({
      occurrence: "2026-12-10T12:01:00.000Z",
      status: "started",
    });
    await journal().finish(second, "completed");
    expect(cursors.list("project-a")).toHaveLength(1);
    expect(cursors.get("project-a", definition.scheduleId)?.status).toBe("completed");
  });

  test("skips past occurrences without retaining per-occurrence history", async () => {
    const { cursors, journal } = setup();
    await journal().skipThrough(definition, "* * * * *", new Date("2026-12-10T12:00:45Z"));
    expect(cursors.list("project-a")).toHaveLength(1);
    expect(cursors.get("project-a", definition.scheduleId)).toMatchObject({
      occurrence: "2026-12-10T12:00:00.000Z",
      status: "skipped",
    });
    expect(await journal().claim(definition, "* * * * *", new Date("2026-12-10T12:01:00Z"))).not.toBeNull();
    expect(cursors.list("project-a")).toHaveLength(1);
  });

  test("exposes only the latest local schedule status through the existing route", async () => {
    const { cursors, journal } = setup();
    const id = await journal().claim(definition, "* * * * *", new Date("2026-12-10T12:00:00Z"));
    await journal().finish(id, "failed");
    const app = createDeviceAutomationRoutes({
      extensionApiMode: recordsExtensionApi,
      scheduleCursors: cursors,
      environmentService: { get: async () => ({ environmentId: "device-a" }) },
    } as never);
    const response = await app.request("/projects/project-a/extensions/automations/runs");
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual([
      {
        runId: id,
        scheduleId: definition.scheduleId,
        scheduledFor: "2026-12-10T12:00:00.000Z",
        status: "failed",
        deviceId: "device-a",
      },
    ]);
  });
});
