import { expect, test } from "bun:test";
import { createMemoryActivity } from "@pstdio/sdk/testing";
import { plannerStorage } from "../data/planner-storage.fixture";
import { seedDefaultTags } from "../data/seed";
import { makeCommandContext } from "./command-context.fixture";
import { createTicketCommand } from "./create-ticket";
import { setTicketAttributeCommand } from "./set-ticket-attribute";
import { deleteTagOptionCommand, setTicketTagsCommand } from "./ticket-tags";
import { updateTicketCommand } from "./update-ticket";

test("inline status and tag edits publish the saved changes once", async () => {
  const storage = plannerStorage();
  const activity = createMemoryActivity();
  const ctx = makeCommandContext({ storage, params: {}, overrides: { activity } });
  const ticket = await createTicketCommand.run(ctx, { title: "Inline history", statusId: "ready" });
  const tag = (await seedDefaultTags(storage)).find((tag) => tag.id === "default-priority")!;
  const option = tag.options[0]!;
  await setTicketAttributeCommand.run(ctx, { rowId: ticket.id, attributeId: "status", value: "done" });
  await setTicketAttributeCommand.run(ctx, { rowId: ticket.id, attributeId: "priority", value: option.id });
  await setTicketAttributeCommand.run(ctx, { rowId: ticket.id, attributeId: "priority", value: option.id });
  const resource = { projectId: ctx.projectId, extensionId: ctx.extensionId, type: "ticket", id: ticket.id };
  const entries = (await activity.query({ resource })).items;
  expect(entries).toHaveLength(2);
  expect(entries).toEqual(
    expect.arrayContaining([
      expect.objectContaining({
        changes: expect.arrayContaining([
          expect.objectContaining({ field: "statusId", before: "ready", after: "done" }),
        ]),
      }),
      expect.objectContaining({
        changes: expect.arrayContaining([
          expect.objectContaining({ field: "tags", afterLabel: `${tag.name}: ${option.name}` }),
        ]),
      }),
    ]),
  );
});

test("board tag edits and option removal record readable history", async () => {
  const storage = plannerStorage();
  const activity = createMemoryActivity();
  const ctx = makeCommandContext({ storage, params: {}, overrides: { activity } });
  const ticket = await createTicketCommand.run(ctx, { title: "History" });
  const tags = await seedDefaultTags(storage);
  const tag = tags.find((tag) => tag.id === "default-priority")!;
  const option = tag.options[0]!;
  await setTicketTagsCommand.run(ctx, { rowId: ticket.id, tagIds: [option.id] });
  const resource = { projectId: ctx.projectId, extensionId: ctx.extensionId, type: "ticket", id: ticket.id };
  expect((await activity.query({ resource })).items).toMatchObject([
    { kind: "change", changes: [{ field: "tags", label: "Tags", afterLabel: `${tag.name}: ${option.name}` }] },
  ]);
  await deleteTagOptionCommand.run(ctx, { tagId: tag.id, optionId: option.id });
  const entries = (await activity.query({ resource })).items;
  expect(entries).toHaveLength(2);
  expect(
    entries.some((entry) =>
      entry.changes?.some(
        (change) => change.beforeLabel === `${tag.name}: ${option.name}` && change.afterLabel === "None",
      ),
    ),
  ).toBe(true);
});

test("a verified session ticket change records the transition on that exact request", async () => {
  const storage = plannerStorage();
  const activity = createMemoryActivity();
  const recorded: { kind: string; summary: string }[] = [];
  const ctx = makeCommandContext({
    storage,
    params: {},
    overrides: {
      activity,
      sessions: {
        actions: {
          record: async (item) => {
            recorded.push(item);
          },
          recent: async () => [],
        },
      },
    },
  });
  const ticket = await createTicketCommand.run(ctx, { title: "Supervisor trial", statusId: "ready" });
  Object.assign(ctx.invocation, {
    authority: {
      version: 1,
      projectId: ctx.projectId,
      deviceId: "test-device",
      subject: { kind: "session-request", sessionId: "session-1", requestId: "session-1:2", deviceId: "test-device" },
    },
  });
  await updateTicketCommand.run(ctx, { id: ticket.id, statusId: "done" });
  expect(recorded).toEqual([{ kind: "ticket-change", summary: expect.stringMatching(/^Moved \S+ from .+ to .+$/) }]);
  const resource = { projectId: ctx.projectId, extensionId: ctx.extensionId, type: "ticket", id: ticket.id };
  const page = await activity.query({ resource });
  expect(page.items).toHaveLength(1);
  expect(JSON.stringify(page.items)).not.toContain("session-1");
});

test("ordinary edits never call the private session writer", async () => {
  const storage = plannerStorage();
  const recorded: string[] = [];
  const ctx = makeCommandContext({
    storage,
    params: {},
    overrides: {
      activity: createMemoryActivity(),
      sessions: {
        actions: {
          record: async (item) => {
            recorded.push(item.summary);
          },
          recent: async () => [],
        },
      },
    },
  });
  const ticket = await createTicketCommand.run(ctx, { title: "Ordinary", statusId: "ready" });
  await updateTicketCommand.run(ctx, { id: ticket.id, statusId: "done" });
  expect(recorded).toEqual([]);
});
