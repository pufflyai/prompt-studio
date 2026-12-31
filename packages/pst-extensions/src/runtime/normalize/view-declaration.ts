import {
  chatRendererSnapshotSchema,
  controlValuesSchema,
  extensionTreeRendererRecordSchema,
  localizableStringSchema,
  packageAssetDescriptorSchema,
  viewToolbarActionSchema,
} from "pst-api-contracts";
import { isViewPresentation, type ViewPresentation } from "pst-api-contracts/extension-kernel";
import { z } from "zod";
import { callbackSchema } from "./composition-declarations";
import { localRefSchema } from "./navigation-declaration";

const native = {
  resourceKind: localRefSchema("resource-kind").optional(),
  refreshEvents: z.array(z.union([z.string().regex(/\./), localRefSchema("event")])).optional(),
  emptyTitle: localizableStringSchema.optional(),
  emptyDescription: localizableStringSchema.optional(),
};
const tabs = z
  .object({
    kind: z.literal("tabs"),
    default: z.string().optional(),
    tabs: z
      .array(
        z
          .object({
            id: z.string().min(1),
            title: localizableStringSchema,
            icon: z.string().optional(),
            view: localRefSchema("view"),
            optionalView: z.boolean().optional(),
          })
          .strict(),
      )
      .min(1),
  })
  .strict()
  .superRefine((value, ctx) => {
    const ids = value.tabs.map(({ id }) => id);
    for (const [index, id] of ids.entries())
      if (ids.indexOf(id) !== index)
        ctx.addIssue({ code: "custom", path: ["tabs", index, "id"], message: `a tab id other than "${id}"` });
    if (value.default !== undefined && !ids.includes(value.default))
      ctx.addIssue({ code: "custom", path: ["default"], message: `one of the tab ids ${ids.join(", ")}` });
  });
const body = z.discriminatedUnion("kind", [
  z
    .object({
      kind: z.literal("actionBar"),
      orientation: z.enum(["vertical", "horizontal"]).optional(),
      query: callbackSchema,
      refreshEvents: native.refreshEvents,
    })
    .strict(),
  tabs,
  z.object({ kind: z.literal("terminal"), resourceKind: native.resourceKind, session: callbackSchema }).strict(),
  z
    .object({
      kind: z.literal("chat"),
      ...native,
      draftKey: z.string().min(1),
      // Sessions releases before PS-1405 still declare these. Accept and drop them so those releases load.
      legacySessionDraft: z.boolean().optional(),
      browserDraft: z.object({}).optional(),
      initial: chatRendererSnapshotSchema.optional(),
      query: callbackSchema,
      onAction: callbackSchema,
      stream: localRefSchema("command").optional(),
      loadDraft: callbackSchema.optional(),
      saveDraft: callbackSchema.optional(),
      resolveLink: callbackSchema.optional(),
      resolveImage: callbackSchema.optional(),
    })
    .strict()
    .refine((chat) => !chat.browserDraft || (!chat.loadDraft && !chat.saveDraft), {
      message: "Browser draft persistence cannot include provider loadDraft or saveDraft callbacks.",
    }),
  z
    .object({
      kind: z.literal("controls"),
      toolbarActions: z.array(viewToolbarActionSchema.extend({ command: localRefSchema("command") })).optional(),
      ...native,
      query: callbackSchema,
      onValueChange: callbackSchema.optional(),
      onApply: callbackSchema.optional(),
      onReset: callbackSchema.optional(),
      defaultValues: controlValuesSchema.optional(),
      density: z.enum(["compact"]).optional(),
    })
    .strict(),
  z
    .object({
      kind: z.literal("file"),
      ...native,
      load: callbackSchema,
      save: callbackSchema.optional(),
      saveMode: z.enum(["auto", "manual"]).optional(),
      document: z
        .object({ metadataKey: z.string().min(1) })
        .strict()
        .optional(),
    })
    .strict(),
  z
    .object({
      kind: z.literal("tree"),
      ...native,
      structure: extensionTreeRendererRecordSchema.shape.structure,
      body: callbackSchema,
      header: callbackSchema.optional(),
      footer: callbackSchema.optional(),
      children: callbackSchema.optional(),
      page: callbackSchema.optional(),
      onMove: callbackSchema.optional(),
      searchable: z.boolean().optional(),
      searchPlaceholder: localizableStringSchema.optional(),
      defaultExpandedSectionIds: z.array(z.string()).optional(),
      defaultExpandedNodeIds: z.array(z.string()).optional(),
    })
    .strict(),
  z
    .object({
      kind: z.literal("dataTable"),
      ...native,
      query: callbackSchema,
      onRowActivate: callbackSchema.optional(),
    })
    .passthrough(),
  z
    .object({
      kind: z.literal("kanban"),
      ...native,
      supportsFieldsOnly: z.boolean().optional(),
      query: callbackSchema,
      onAttributeChange: callbackSchema.optional(),
      onMove: callbackSchema.optional(),
      onColumnAction: callbackSchema.optional(),
      onRowActivate: callbackSchema.optional(),
    })
    .passthrough(),
  z
    .object({
      kind: z.literal("resourceList"),
      ...native,
      supportsFieldsOnly: z.boolean().optional(),
      query: callbackSchema,
      onAttributeChange: callbackSchema.optional(),
      onColumnAction: callbackSchema.optional(),
      onRowActivate: callbackSchema.optional(),
    })
    .passthrough(),
  z
    .object({
      kind: z.literal("webview"),
      entry: packageAssetDescriptorSchema,
      title: localizableStringSchema.optional(),
      capabilities: z.array(z.string()).optional(),
    })
    .strict(),
]);
export const viewDeclarationSchema = z
  .object({
    id: z.string(),
    ref: localRefSchema("view"),
    title: localizableStringSchema,
    icon: z.string().optional(),
    header: z
      .object({ view: localRefSchema("view") })
      .strict()
      .optional(),
    content: z.unknown().optional(),
    presentation: z.custom<ViewPresentation>(isViewPresentation).optional(),
    body,
  })
  .strict()
  .refine(
    (view) => !view.presentation || view.presentation.kind === view.body.kind,
    "Presentation does not match the view source",
  );
