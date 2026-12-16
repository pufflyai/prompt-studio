import { expect, test } from "bun:test";
import { createMemoryStorage } from "@pstdio/sdk/testing";
import { putTag } from "../data/collections";
import { readTicketTags } from "../data/tag-operations";
import { plannerSchemaChanged, plannerTicketsChanged } from "../events";
import { makeCommandArgs } from "./command-context.fixture";
import {
  applyTicketTagDraftCommand,
  deleteTagOptionCommand,
  deleteTicketTagCommand,
  resolveEpicTypeCommand,
} from "./ticket-tags";

for (const mode of ["option", "draft", "tag"] as const) {
  test(`publishes changed board fields after deleting a ${mode}`, async () => {
    const storage = createMemoryStorage();
    const { tags } = await readTicketTags(storage);
    const tag = tags[0];
    const option = tag.options[0];
    const events: unknown[] = [];
    const overrides = {
      events: {
        emit: async (event: unknown, payload: unknown) => {
          const current = (await readTicketTags(storage)).tags.find((item) => item.id === tag.id);
          if (mode === "tag") expect(current).toBeUndefined();
          else expect(current?.options.some((item) => item.id === option.id)).toBe(false);
          events.push({ event, payload });
          return { delivered: 0 };
        },
      },
    };
    if (mode === "option")
      await deleteTagOptionCommand.run(
        ...makeCommandArgs({ storage, overrides, params: { tagId: tag.id, optionId: option.id } }),
      );
    if (mode === "draft")
      await applyTicketTagDraftCommand.run(
        ...makeCommandArgs({ storage, overrides, params: { tagId: tag.id, optionIdsToDelete: [option.id] } }),
      );
    if (mode === "tag")
      await deleteTicketTagCommand.run(...makeCommandArgs({ storage, overrides, params: { tagId: tag.id } }));
    expect(events).toEqual([
      { event: plannerTicketsChanged, payload: {} },
      { event: plannerSchemaChanged, payload: {} },
    ]);
  });
}

test("concurrent Epic activation and retry reuse one project option", async () => {
  const storage = createMemoryStorage();
  const activate = () => resolveEpicTypeCommand.run(...makeCommandArgs({ storage, params: {} }));
  const [first, second] = await Promise.all([activate(), activate()]);
  expect(second).toEqual(first);
  expect(await activate()).toEqual(first);
  const type = (await readTicketTags(storage)).tags.find((tag) => tag.id === "default-type")!;
  const epics = type.options.filter((option) => option.name === "Epic");
  expect(epics).toHaveLength(1);
  expect(first).toEqual({ status: "resolved", tagId: type.id, optionId: epics[0].id });
});

test("resolve competing tags and options by project-local ID", async () => {
  const storage = createMemoryStorage();
  const other = createMemoryStorage();
  const { tags } = await readTicketTags(storage);
  const type = tags.find((tag) => tag.id === "default-type")!;
  const custom = { ...type, id: "custom", options: ["a", "b"].map((id) => ({ ...type.options[0], id, name: "Epic" })) };
  await putTag(storage, custom);
  const resolve = (params: { tagId?: string; optionId?: string }) =>
    resolveEpicTypeCommand.run(...makeCommandArgs({ storage, params }));
  expect(await resolve({})).toMatchObject({
    status: "select-tag",
    candidates: expect.arrayContaining([{ id: custom.id, name: "Type" }]),
  });
  expect(await resolve({ tagId: custom.id })).toEqual({
    status: "select-option",
    tagId: custom.id,
    candidates: [
      { id: "a", name: "Epic" },
      { id: "b", name: "Epic" },
    ],
  });
  expect(await resolve({ tagId: custom.id, optionId: "b" })).toEqual({
    status: "resolved",
    tagId: custom.id,
    optionId: "b",
  });
  expect((await readTicketTags(storage)).tags.find((tag) => tag.id === custom.id)).toEqual(custom);
  await expect(
    resolveEpicTypeCommand.run(
      ...makeCommandArgs({ storage: other, projectId: "other", params: { tagId: custom.id } }),
    ),
  ).rejects.toThrow("Unknown project tag");
});

test("retry publishes the schema after a partial activation", async () => {
  const storage = createMemoryStorage();
  const events: unknown[] = [];
  let interrupted = true;
  const activate = () =>
    resolveEpicTypeCommand.run(
      ...makeCommandArgs({
        storage,
        params: {},
        overrides: {
          events: {
            emit: async (event: unknown) => {
              if (interrupted) {
                interrupted = false;
                throw new Error("interrupted");
              }
              events.push(event);
              return { delivered: 0 };
            },
          },
        },
      }),
    );
  await expect(activate()).rejects.toThrow("interrupted");
  const saved = (await readTicketTags(storage)).tags.find((tag) => tag.id === "default-type")!;
  const epic = saved.options.find((option) => option.name === "Epic")!;
  expect(await activate()).toEqual({ status: "resolved", tagId: saved.id, optionId: epic.id });
  expect(events).toEqual([plannerTicketsChanged, plannerSchemaChanged]);
});
