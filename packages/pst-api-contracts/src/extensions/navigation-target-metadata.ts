import { z } from "zod";
import { isNavigationHref, isPromptStudioHref } from "../extension-kernel/navigation-href";
import { isFileSourcePosition } from "../extension-kernel/source-position";
import type { FileSourcePosition, PageParams } from "../extension-kernel/types/pages";
import { pageParamValueSchema } from "./page-params-schema";
import { extensionResourceRefSchema } from "./resource-ref";
import { commandTargetSchema, contributionRefSchema, pageRefSchema, panelRefSchema } from "./workbench-refs-metadata";

const sourcePositionSchema = z
  .object({
    line: z.number().int().positive(),
    column: z.number().int().positive().optional(),
    endLine: z.number().int().positive().optional(),
    endColumn: z.number().int().positive().optional(),
  })
  .refine(isFileSourcePosition, "Expected ordered source coordinates");

const sectionSchema = z.object({
  anchors: z.array(
    z.object({ id: z.string(), heading: z.string(), occurrence: z.number().int().nonnegative().optional() }),
  ),
});

export interface MetadataPageTarget {
  kind: "page";
  page: z.infer<typeof pageRefSchema>;
  resource?: z.infer<typeof extensionResourceRefSchema>;
  open?: "preview" | "pin";
  region?: "main" | "side" | "secondary";
  section?: z.infer<typeof sectionSchema>;
  position?: FileSourcePosition;
  params?: PageParams;
  tab?: string;
  parent?: MetadataPageTarget;
  intent?: "open" | "restore";
}

const pageTargetSchema: z.ZodType<MetadataPageTarget> = z
  .lazy(() =>
    z
      .object({
        kind: z.literal("page"),
        page: pageRefSchema,
        resource: extensionResourceRefSchema.optional(),
        open: z.enum(["preview", "pin"]).optional(),
        region: z.enum(["main", "side", "secondary"]).optional(),
        section: sectionSchema.optional(),
        position: sourcePositionSchema.optional(),
        params: z.record(z.string(), pageParamValueSchema).optional(),
        tab: z.string().min(1).optional(),
        parent: pageTargetSchema.optional(),
        intent: z.enum(["open", "restore"]).optional(),
      })
      .refine((value) => !(value.position && value.section), "Choose a source position or a heading section")
      .refine(
        (value) => !value.region || value.region === "main" || value.resource !== undefined,
        "A panel page target requires a resource",
      ),
  )
  .meta({ id: "WorkbenchMetadataPageTarget" });

type MetadataNavigationOperation =
  | MetadataPageTarget
  | {
      kind: "panel";
      panel: z.infer<typeof panelRefSchema>;
      resource?: z.infer<typeof extensionResourceRefSchema>;
      open?: "preview" | "pin";
      region?: "main" | "side" | "secondary";
    };

// Keep declaration emission from expanding each nested navigation schema until it loses reference fields.
const navigationOperationSchema: z.ZodType<MetadataNavigationOperation> = z.union([
  pageTargetSchema,
  z.object({
    kind: z.literal("panel"),
    panel: panelRefSchema,
    resource: extensionResourceRefSchema.optional(),
    open: z.enum(["preview", "pin"]).optional(),
    region: z.enum(["main", "side", "secondary"]).optional(),
  }),
]);

export interface MetadataDialogTarget extends Pick<MetadataPageTarget, "page" | "resource" | "params"> {
  kind: "dialog";
}
const dialogTargetSchema: z.ZodType<MetadataDialogTarget> = z
  .object({
    kind: z.literal("dialog"),
    page: pageRefSchema,
    resource: extensionResourceRefSchema.optional(),
    params: z.record(z.string(), pageParamValueSchema).optional(),
  })
  .strict();

export const navigationTargetSchema = z.union([
  dialogTargetSchema,
  navigationOperationSchema,
  z
    .object({
      kind: z.literal("viewer"),
      operation: z.enum(["switch", "replace"]),
      from: extensionResourceRefSchema.optional(),
      resource: extensionResourceRefSchema,
      page: pageRefSchema.optional(),
      section: sectionSchema.optional(),
      position: sourcePositionSchema.optional(),
    })
    .strict()
    .refine(
      (value) => value.from !== undefined || value.page !== undefined,
      "A resource-free landing requires its destination page",
    )
    .refine((value) => !(value.position && value.section), "Choose a source position or a heading section"),
  z.object({ kind: z.literal("status"), item: contributionRefSchema("status-bar-item") }).strict(),
  z.object({ kind: z.literal("command"), target: commandTargetSchema }),
  z.object({
    kind: z.literal("href"),
    href: z
      .string()
      .refine(
        (href) => isNavigationHref(href) || isPromptStudioHref(href),
        "Expected an HTTP or HTTPS URL or a Prompt Studio link",
      ),
  }),
  z.object({ kind: z.literal("compound"), targets: z.array(navigationOperationSchema).min(1) }),
]);
