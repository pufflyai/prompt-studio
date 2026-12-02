import { expect, test } from "bun:test";
import { createMemoryStorage } from "@pstdio/sdk/testing";
import { makeCommandArgs } from "../../commands/command-context.fixture";
import { createDeadlineCommand, updateDeadlineCommand } from "./deadline-commands";
import { timelineSettingsCommand } from "./timeline-settings";

test("milestone settings show saved names and dates without tickets", async () => {
  const [ctx] = makeCommandArgs({ storage: createMemoryStorage(), params: {} });
  expect(await timelineSettingsCommand.run(ctx, {})).toEqual({ deadlines: [] });
  const milestone = await createDeadlineCommand.run(ctx, { name: "Preview", date: "2026-12-11" });
  await updateDeadlineCommand.run(ctx, { deadline: milestone!.id, date: "2026-12-18", name: "" });
  expect((await timelineSettingsCommand.run(ctx, {})).deadlines).toEqual([{ id: milestone!.id, date: "2026-12-18" }]);
});

test("milestone edits can save a literal name that the CLI uses to clear the field", async () => {
  const [ctx] = makeCommandArgs({ storage: createMemoryStorage(), params: {} });
  const milestone = await createDeadlineCommand.run(ctx, { name: "Preview", date: "2026-12-11" });
  const deadline = milestone!.id;
  expect(await updateDeadlineCommand.run(ctx, { deadline, name: "none", literalName: true })).toMatchObject({
    name: "none",
  });
  expect(await updateDeadlineCommand.run(ctx, { deadline, name: "none" })).not.toHaveProperty("name");
});
