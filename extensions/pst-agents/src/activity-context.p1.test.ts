import { expect, test } from "bun:test";
import { activityList } from "./agent-ui";
import { openSettings } from "./editors";
import { runIndex } from "./indexes";
import { routineFixture } from "./routine.test-fixture";
import { routineIndex } from "./routine-indexes";
import { createRoutine, pauseRoutine, readRoutine } from "./routines";

// The first full Supervisor fixture can exceed Bun's default timeout on Windows CI.
test("context destinations keep independent side tabs for the same agent", async () => {
  const { ctx, agent } = await routineFixture();
  const targets: unknown[] = [];
  ctx.navigation.open = (target) => {
    targets.push(target);
  };
  for (const section of ["instructions", "memory", "routines"] as const)
    await openSettings.run(ctx, { agentId: agent.id, section });
  expect(targets).toMatchObject(
    ["instructions", "memory", "routines"].map((section) => ({
      kind: "page",
      region: "side",
      resource: { id: `${agent.id}:${section}` },
      params: { "settings-tab": section, "context-agent": agent.id },
    })),
  );
}, 15_000);
test("Activity shows the next three enabled routines in order", async () => {
  const { ctx, agent } = await routineFixture();
  await ctx.storage.records.defineIndexes([runIndex, routineIndex]);
  const initial = await ctx.storage.records.query({ index: routineIndex.name, fields: ["id"] });
  const routines = await Promise.all(initial.records.map(({ fields }) => readRoutine(ctx, String(fields.id))));
  for (const time of ["22:00", "03:45", "16:00", "09:20", "10:00"]) {
    routines.push(
      await createRoutine(ctx, { agentId: agent.id, name: `Task ${time}`, time, timezone: "UTC", prompt: "Review" }),
    );
  }
  routines.sort((a, b) => a.nextDueAt.localeCompare(b.nextDueAt));
  const paused = routines.shift()!;
  await pauseRoutine(ctx, paused.id, paused.revision, false);
  const result = await activityList.run(ctx, { agentId: agent.id });
  expect(result.upcoming).toEqual(
    routines
      .slice(0, 3)
      .map(({ id, name, nextDueAt }) => ({ kind: "routine" as const, id, title: name, dueAt: nextDueAt })),
  );
});
