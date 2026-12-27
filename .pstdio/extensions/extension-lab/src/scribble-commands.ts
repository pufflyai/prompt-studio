import {
  type CommandContext,
  defineCommand,
  type JsonObject,
  l10n,
  params,
  type ResourceRef,
  type ResourceResolution,
} from "@pstdio/sdk/extensions";
import { scribbleIconOptions } from "./scribble-icons";
import {
  deleteScribblePageRecord,
  readScribblePageEntries,
  saveScribblePage,
  updateScribblePageFields,
} from "./scribble-pages-storage";
import { isScribbleSample, scribbleDocumentKind, scribbleDocumentPage, scribbleResource } from "./scribble-refs";
import { examplesChanged } from "./state-events";

// The host fills this from the open page or the chosen row: the resource type followed by "Id".
const target = { scribbleDocumentId: params.text({ required: true, resolvedFrom: "resource" }) };
export const scribbleTitleInput = params.text({ required: true, label: l10n("scribble.pageName", "Note name") });

const findPage = async (ctx: Pick<CommandContext, "storage">, id: string | undefined) =>
  (await readScribblePageEntries(ctx.storage)).find((entry) => entry.document.id === id);

/** Each edit writes only its own fields, so a rename and a text save never undo each other. */
export const editScribblePage = async (
  ctx: Pick<CommandContext, "storage" | "events">,
  id: string,
  fields: JsonObject,
) => {
  if (!(await findPage(ctx, id))) throw new Error("Page not found");
  await updateScribblePageFields(ctx.storage, id, fields);
  await ctx.events.emit(examplesChanged, { name: "scribble" });
  return { id };
};

/** Tells the note's Activity what changed. Its text is left out, because it saves while people type. */
export const publishScribbleChange = async (
  ctx: Pick<CommandContext, "storage" | "activity" | "extensionId" | "projectId">,
  { id, title }: { id: string; title: string },
  change: { field: string; before: string; after: string },
) => {
  if (change.before === change.after) return;
  await ctx.activity.publish(scribbleResource(id, title, false, ctx), {
    key: ctx.storage.records.ids.create(),
    kind: "change",
    body: `Changed ${change.field}`,
    changes: [change],
  });
};

export const createScribblePage = defineCommand({
  id: "scribble.pages.create",
  title: l10n("commands.scribbleCreatePage", "New page"),
  cli: { path: ["scribble", "pages", "create"] },
  mutating: true,
  // Any parameter would make the host ask for it first; a new page opens in one click.
  params: {},
  async run(ctx) {
    const id = ctx.storage.records.ids.create();
    // The cursor starts in the empty title line, which also names the note.
    const title = "";
    await saveScribblePage(ctx.storage, id, title, "file-text", "");
    await ctx.events.emit(examplesChanged, { name: "scribble" });
    ctx.navigation.open({
      kind: "page",
      page: scribbleDocumentPage,
      resource: scribbleResource(id, title, false, ctx),
    });
    return { id, title };
  },
});

export const updateScribblePageCommand = defineCommand({
  id: "scribble.pages.update",
  title: l10n("commands.scribbleUpdatePage", "Edit page"),
  cli: { path: ["scribble", "pages", "update"] },
  mutating: true,
  params: {
    id: params.text({ required: true }),
    title: params.text({ required: false }),
    icon: params.text({ required: false }),
    content: params.markdown({ required: false }),
  },
  run: (ctx, { id, title, icon, content }) =>
    editScribblePage(ctx, id, {
      ...(title === undefined ? {} : { title: title.trim() }),
      ...(icon === undefined ? {} : { icon }),
      ...(content === undefined ? {} : { content }),
    }),
});

export const renameScribblePage = defineCommand({
  id: "scribble.pages.rename",
  title: l10n("commands.scribbleRenamePage", "Rename note"),
  mutating: true,
  params: { ...target, title: scribbleTitleInput },
  resourceMutation: {
    kind: "rename",
    resourceType: scribbleDocumentKind.id,
    idParam: "scribbleDocumentId",
    labelParam: "title",
  },
  async run(ctx, { scribbleDocumentId: id, title: input }) {
    const title = input.trim();
    if (!title) throw new Error("Enter a page name");
    const before = (await findPage(ctx, id))?.document.title ?? "";
    const result = await editScribblePage(ctx, id, { title });
    await publishScribbleChange(ctx, { id, title }, { field: "name", before, after: title });
    return result;
  },
});

export const changeScribbleIcon = defineCommand({
  id: "scribble.pages.icon",
  title: l10n("commands.scribbleChangeIcon", "Change icon"),
  mutating: true,
  params: {
    ...target,
    icon: params.select({
      required: true,
      label: l10n("scribble.pageIcon", "Icon"),
      options: scribbleIconOptions,
      allowCustomValues: true,
    }),
  },
  run: (ctx, { scribbleDocumentId, icon }) => editScribblePage(ctx, scribbleDocumentId, { icon }),
});

export const toggleScribbleFavorite = defineCommand({
  id: "scribble.pages.favorite",
  title: l10n("commands.scribbleFavorite", "Add or remove favorite"),
  mutating: true,
  params: target,
  async run(ctx, { scribbleDocumentId }) {
    const page = await findPage(ctx, scribbleDocumentId);
    return editScribblePage(ctx, scribbleDocumentId, { favorite: !page?.favorite });
  },
});

export const deleteScribblePage = defineCommand({
  id: "scribble.pages.delete",
  title: l10n("commands.scribbleDeletePage", "Delete note"),
  cli: { path: ["scribble", "pages", "delete"] },
  mutating: true,
  params: target,
  resourceMutation: { kind: "remove", resourceType: scribbleDocumentKind.id, idParam: "scribbleDocumentId" },
  async run(ctx, { scribbleDocumentId: id }) {
    if (isScribbleSample(id)) throw new Error("The sample notes stay in the notebook.");
    if (!(await findPage(ctx, id))) throw new Error("Page not found");
    await deleteScribblePageRecord(ctx.storage, id);
    await ctx.resources.removed({ type: scribbleDocumentKind.id, id });
    await ctx.events.emit(examplesChanged, { name: "scribble" });
    return { id };
  },
});

/** Keeps the title, icon and Actions of an open page current. */
export const resolveScribblePage = defineCommand({
  id: "scribble.pages.resolve",
  title: l10n("commands.scribbleResolvePage", "Resolve page"),
  async run(ctx) {
    const page = await findPage(ctx, ctx.resource?.id);
    if (!page) return null;
    const { id, title, icon } = page.document;
    return { ...scribbleResource(id, title, page.favorite, ctx), icon };
  },
});

/** Lets the platform check a note before it reads or saves Activity, and open it from a link. */
export const resolveScribblePages = defineCommand({
  id: "scribble.pages.resolve-many",
  title: l10n("commands.scribbleResolvePages", "Resolve pages"),
  params: { resources: params.json<ResourceRef[]>() },
  async run(ctx, { resources = [] }) {
    const pages = new Map((await readScribblePageEntries(ctx.storage)).map((page) => [page.document.id, page]));
    return resources.flatMap<ResourceResolution>(({ type, id }) => {
      const page = type === scribbleDocumentKind.id ? pages.get(id) : undefined;
      if (!page) return [];
      const resource = scribbleResource(id, page.document.title, page.favorite, ctx);
      return [{ resource, target: { kind: "page", page: scribbleDocumentPage, resource } }];
    });
  },
});

export const scribbleCommands = [
  createScribblePage,
  updateScribblePageCommand,
  renameScribblePage,
  changeScribbleIcon,
  toggleScribbleFavorite,
  deleteScribblePage,
  resolveScribblePage,
  resolveScribblePages,
];
