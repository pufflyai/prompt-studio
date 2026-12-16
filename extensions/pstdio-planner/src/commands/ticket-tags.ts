import { defineCommand, params } from "@pstdio/sdk/extensions";
import { migratePlannerStorage } from "../data/migrate-storage";
import { resolveTagId } from "../data/resolve";
import { resolveEpicType } from "../data/resolve-epic-type";
import {
  applyTagDraft,
  createTagOption,
  createTicketTag,
  deleteTagOption,
  deleteTicketTag,
  readTicketTags,
  setTicketTags,
  type TagDraftOptionCreate,
  type TagDraftOptionUpdate,
  updateTagOption,
  updateTicketTag,
} from "../data/tag-operations";
import { withTicketTagIds } from "../data/ticket-tags";
import { plannerSchemaChanged, plannerTicketsChanged } from "../events";

export const readTicketTagsCommand = defineCommand({
  id: "ticket-tag.read",
  title: "Read ticket tags",
  cli: { examples: ["pstdio pstdio.planner ticket-tag read"] },
  async run(ctx, _commandParams) {
    await migratePlannerStorage(ctx);
    return readTicketTags(ctx.storage);
  },
});

export const resolveEpicTypeCommand = defineCommand({
  id: "ticket-tag.resolve-epic-type",
  cli: true,
  mutating: true,
  title: "Resolve the project Epic type",
  params: {
    tagId: params.text({ label: "Type tag ID", required: false }),
    optionId: params.text({ label: "Epic option ID", required: false }),
  },
  async run(ctx, input) {
    const binding = await resolveEpicType(ctx.storage, input);
    if (binding.status === "resolved") {
      await ctx.events.emit(plannerTicketsChanged, {});
      await ctx.events.emit(plannerSchemaChanged, {});
    }
    return binding;
  },
});

export const createTicketTagCommand = defineCommand({
  id: "ticket-tag.create",
  mutating: true,
  title: "Create ticket tag",
  cli: {
    examples: ["pstdio pstdio.planner ticket-tag create --name Priority --type single_select"],
  },
  params: {
    name: params.text({ label: "Name", required: true }),
    type: params.text({ label: "Type", required: false }),
  },
  async run(ctx, commandParams) {
    const type = commandParams.type === "multi_select" ? "multi_select" : "single_select";
    const result = await createTicketTag({
      ...ctx,
      name: commandParams.name,
      type,
    });
    await ctx.events.emit(plannerTicketsChanged, {});
    await ctx.events.emit(plannerSchemaChanged, {});
    return result;
  },
});

export const updateTicketTagCommand = defineCommand({
  id: "ticket-tag.update",
  mutating: true,
  title: "Update ticket tag",
  cli: {
    examples: ["pstdio pstdio.planner ticket-tag update --tag-id default-priority --sort-order 0"],
  },
  params: {
    tagId: params.text({ label: "Tag", required: true }),
    name: params.text({ label: "Name", required: false }),
    type: params.text({ label: "Type", required: false }),
    sortOrder: params.number({ label: "Sort order", required: false }),
  },
  async run(ctx, commandParams) {
    const type =
      commandParams.type === "multi_select" || commandParams.type === "single_select" ? commandParams.type : undefined;
    const result = await updateTicketTag({
      ...ctx,
      tagId: commandParams.tagId,
      name: commandParams.name,
      type,
      sortOrder: commandParams.sortOrder,
    });
    await ctx.events.emit(plannerTicketsChanged, {});
    await ctx.events.emit(plannerSchemaChanged, {});
    return result;
  },
});

export const deleteTicketTagCommand = defineCommand({
  id: "ticket-tag.delete",
  mutating: true,
  title: "Delete ticket tag",
  cli: {
    examples: ["pstdio pstdio.planner ticket-tag delete --tag Priority"],
  },
  params: {
    tagId: params.text({ label: "Tag", required: false }),
    tag: params.text({ label: "Tag name", required: false }),
  },
  async run(ctx, commandParams) {
    const tagId = commandParams.tagId ?? (await resolveTagId(ctx.storage, commandParams.tag ?? ""));
    const result = await deleteTicketTag({ ...ctx, tagId });
    await ctx.events.emit(plannerTicketsChanged, {});
    await ctx.events.emit(plannerSchemaChanged, {});
    return result;
  },
});

export const createTagOptionCommand = defineCommand({
  id: "ticket-tag.create-option",
  mutating: true,
  title: "Create tag option",
  cli: {
    examples: ["pstdio pstdio.planner ticket-tag create-option --tag-id default-priority --name Urgent --color red"],
  },
  params: {
    tagId: params.text({ label: "Tag", required: true }),
    name: params.text({ label: "Name", required: true }),
    color: params.text({ label: "Color", required: false }),
    icon: params.text({ label: "Icon", required: false }),
    description: params.text({ label: "Description", required: false }),
  },
  async run(ctx, commandParams) {
    const result = await createTagOption({
      ...ctx,
      tagId: commandParams.tagId,
      name: commandParams.name,
      color: commandParams.color,
      icon: commandParams.icon,
      description: commandParams.description,
    });
    await ctx.events.emit(plannerTicketsChanged, {});
    await ctx.events.emit(plannerSchemaChanged, {});
    return result;
  },
});

export const updateTagOptionCommand = defineCommand({
  id: "ticket-tag.update-option",
  mutating: true,
  title: "Update tag option",
  cli: {
    examples: [
      "pstdio pstdio.planner ticket-tag update-option --tag-id default-priority --option-id default-priority-urgent --color red",
    ],
  },
  params: {
    tagId: params.text({ label: "Tag", required: true }),
    optionId: params.text({ label: "Option", required: true }),
    name: params.text({ label: "Name", required: false }),
    color: params.text({ label: "Color", required: false }),
    sortOrder: params.number({ label: "Sort order", required: false }),
    icon: params.text({ label: "Icon", required: false }),
    description: params.text({ label: "Description", required: false }),
  },
  async run(ctx, commandParams) {
    const result = await updateTagOption({
      ...ctx,
      tagId: commandParams.tagId,
      optionId: commandParams.optionId,
      name: commandParams.name,
      color: commandParams.color,
      sortOrder: commandParams.sortOrder,
      icon: commandParams.icon,
      description: commandParams.description,
    });
    await ctx.events.emit(plannerTicketsChanged, {});
    await ctx.events.emit(plannerSchemaChanged, {});
    return result;
  },
});

export const deleteTagOptionCommand = defineCommand({
  id: "ticket-tag.delete-option",
  mutating: true,
  title: "Delete tag option",
  cli: {
    examples: [
      "pstdio pstdio.planner ticket-tag delete-option --tag-id default-priority --option-id default-priority-urgent",
    ],
  },
  params: {
    tagId: params.text({ label: "Tag", required: true }),
    optionId: params.text({ label: "Option", required: true }),
  },
  async run(ctx, commandParams) {
    const result = await deleteTagOption({
      ...ctx,
      tagId: commandParams.tagId,
      optionId: commandParams.optionId,
    });
    await ctx.events.emit(plannerTicketsChanged, {});
    await ctx.events.emit(plannerSchemaChanged, {});
    return result;
  },
});

export const applyTicketTagDraftCommand = defineCommand({
  id: "ticket-tag.apply-draft",
  mutating: true,
  title: "Apply ticket tag draft",
  cli: {
    examples: [
      "pstdio pstdio.planner ticket-tag apply-draft --tag-id default-priority --options-to-update '[]' --options-to-create '[]' --option-ids-to-delete '[]'",
    ],
  },
  params: {
    tagId: params.text({ label: "Tag", required: true }),
    name: params.text({ label: "Name", required: false }),
    type: params.text({ label: "Type", required: false }),
    optionsToCreate: params.json<TagDraftOptionCreate[]>(),
    optionsToUpdate: params.json<TagDraftOptionUpdate[]>(),
    optionIdsToDelete: params.json<string[]>(),
  },
  async run(ctx, commandParams) {
    const type =
      commandParams.type === "multi_select" || commandParams.type === "single_select" ? commandParams.type : undefined;
    const result = await applyTagDraft({
      ...ctx,
      tagId: commandParams.tagId,
      name: commandParams.name,
      type,
      optionsToCreate: commandParams.optionsToCreate ?? [],
      optionsToUpdate: commandParams.optionsToUpdate ?? [],
      optionIdsToDelete: commandParams.optionIdsToDelete ?? [],
    });
    await ctx.events.emit(plannerTicketsChanged, {});
    await ctx.events.emit(plannerSchemaChanged, {});
    return result;
  },
});

export const setTicketTagsCommand = defineCommand({
  id: "set-ticket-tags",
  mutating: true,
  title: "Set ticket tags",
  params: {
    rowId: params.text({ label: "Ticket", required: true }),
    tagIds: params.json<string[]>(),
  },
  async run(ctx, commandParams) {
    const result = await setTicketTags({
      ...ctx,
      ticketId: commandParams.rowId,
      tagIds: commandParams.tagIds ?? [],
    });
    await ctx.events.emit(plannerTicketsChanged, {});
    return result && withTicketTagIds(result);
  },
});
