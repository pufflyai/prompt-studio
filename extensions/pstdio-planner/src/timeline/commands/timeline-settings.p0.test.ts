import { expect, test } from "bun:test";
import { createMemoryStorage } from "@pstdio/sdk/testing";
import { makeCommandArgs } from "../../commands/command-context.fixture";
import { createTicketTagCommand } from "../../commands/ticket-tags";
import { createDeadlineCommand, updateDeadlineCommand } from "./deadline-commands";
import { timelineSettingsCommand } from "./timeline-settings";
import { createTrackCommand, renameTrackCommand } from "./track-commands";

test("Timeline settings show current track names and milestone dates even without tickets", async () => {
  const [ctx] = makeCommandArgs({ storage: createMemoryStorage(), params: {} });
  expect(await timelineSettingsCommand.run(ctx, {})).toEqual({ tracks: [], deadlines: [] });

  const track = await createTrackCommand.run(ctx, { name: "Desktop" });
  const milestone = await createDeadlineCommand.run(ctx, { name: "Preview", date: "2026-12-11" });
  await renameTrackCommand.run(ctx, { track: track.id, name: "Workbench" });
  await updateDeadlineCommand.run(ctx, { deadline: milestone!.id, date: "2026-12-18", name: "" });

  const settings = await timelineSettingsCommand.run(ctx, {});
  expect(settings.tracks).toEqual([expect.objectContaining({ id: track.id, name: "Workbench" })]);
  expect(settings.deadlines).toEqual([{ id: milestone!.id, date: "2026-12-18" }]);
});

test("Timeline settings still show milestones when the Track tag needs repair", async () => {
  const [ctx] = makeCommandArgs({ storage: createMemoryStorage(), params: {} });
  await createTicketTagCommand.run(ctx, { name: "Track", type: "multi_select" });
  const milestone = await createDeadlineCommand.run(ctx, { date: "2026-12-18" });

  expect(await timelineSettingsCommand.run(ctx, {})).toEqual({
    tracks: [],
    trackError: expect.stringContaining("Track must be a single-select property"),
    deadlines: [milestone!],
  });
});
