import { extensionPanelRegions } from "@pstdio/sdk/extensions";
import {
  createPagePlaceholderBreadcrumbSchema,
  localizableStringSchema,
  pageParamDefinitionsSchema,
  regionSettingsSchema,
} from "pst-api-contracts";
import { z } from "zod";
import { localRefSchema, navigationDeclarationSchema } from "./navigation-declaration";

export const callbackSchema = z.custom<(...args: never[]) => unknown>(
  (value) => typeof value === "function",
  "a callback function",
);
const region = z.enum(extensionPanelRegions);
const presentation = {
  mountStrategy: z.enum(["active", "keep-mounted"]).optional(),
  hiddenByDefault: z.boolean().optional(),
  headerBorderBottom: z.boolean().optional(),
  tab: z
    .object({
      query: callbackSchema,
      refreshEvents: z.array(z.union([z.string().regex(/\./), localRefSchema("event")])).optional(),
    })
    .strict()
    .optional(),
};
const resource = z.object({ kinds: z.array(localRefSchema("resource-kind")).min(1) }).strict();
const empty = z.union([
  localRefSchema("view"),
  z
    .object({
      view: localRefSchema("view"),
      breadcrumb: createPagePlaceholderBreadcrumbSchema(navigationDeclarationSchema).optional(),
    })
    .strict(),
]);
const cardinality = z.enum(["one", "many"]);
const binding = resource.extend({
  view: localRefSchema("view"),
  add: navigationDeclarationSchema.optional(),
});
const staticItem = z
  .object({ kind: z.literal("view"), view: localRefSchema("view"), presence: z.enum(["fixed", "open", "closed"]) })
  .strict();
const slotItem = z.discriminatedUnion("kind", [
  staticItem,
  z.object({ kind: z.literal("binding"), binding: binding.extend({ cardinality }) }).strict(),
]);
const placementItem = z.discriminatedUnion("kind", [
  staticItem,
  // Installed extensions can still send the setting. It no longer changes anything.
  z.object({ kind: z.literal("binding"), binding: binding.extend({ cardinality: cardinality.optional() }) }).strict(),
]);
const slot = z
  .object({
    id: z.string(),
    region,
    item: slotItem,
    order: z.number().optional(),
    openOn: z.literal("page-resource").optional(),
    addableIn: z.array(region).optional(),
    movableTo: z.array(region).optional(),
    ...presentation,
  })
  .strict()
  .superRefine((value, ctx) => {
    if (value.movableTo && !value.movableTo.includes(value.region))
      ctx.addIssue({ code: "custom", path: ["movableTo"], message: "an array including the initial region" });
    if (value.openOn && value.item.kind !== "binding")
      ctx.addIssue({ code: "custom", path: ["openOn"], message: "a resource-binding item for page-resource" });
  });
export const pageDeclarationSchema = z
  .object({
    id: z.string(),
    ref: localRefSchema("page"),
    title: localizableStringSchema,
    icon: z.string().optional(),
    path: z.string(),
    params: pageParamDefinitionsSchema.optional(),
    regionSettings: z
      .object({
        main: z.object({ showHeader: z.boolean().optional() }).strict().optional(),
        side: z.object({ showHeader: z.boolean().optional() }).strict().optional(),
        secondary: z.object({ showHeader: z.boolean().optional() }).strict().optional(),
      })
      .strict()
      .optional(),
    mode: localRefSchema("mode"),
    parent: localRefSchema("page").optional(),
    resource: resource.optional(),
    document: z
      .object({ metadataKey: z.string().refine((key) => key.trim().length > 0) })
      .strict()
      .optional(),
    main: z.discriminatedUnion("kind", [
      z.object({ kind: z.literal("group"), default: localRefSchema("page") }).strict(),
      z
        .object({
          kind: z.literal("view"),
          view: localRefSchema("view"),
          cardinality,
          presentation: z.enum(["page", "tabs"]).optional(),
          reuseViewForResources: z.boolean().optional(),
          empty: empty.optional(),
          ...presentation,
        })
        .strict(),
      z
        .object({
          kind: z.literal("panels"),
          fixedTabs: z.boolean().optional(),
          empty: empty.optional(),
          landing: z.union([z.string(), localRefSchema("placement")]).optional(),
        })
        .strict(),
    ]),
    panelView: localRefSchema("placement").optional(),
    slots: z.array(slot),
    panels: z.record(z.string(), z.unknown()),
  })
  .strict()
  .superRefine((value, ctx) => {
    if (value.document && !value.resource)
      ctx.addIssue({ code: "custom", path: ["document"], message: "a routed resource for document selection" });
  });
export const placementDeclarationSchema = z
  .object({
    id: z.string(),
    ref: localRefSchema("placement"),
    replaces: z
      .array(z.object({ kind: z.literal("page-slot"), page: localRefSchema("page"), id: z.string().min(1) }).strict())
      .optional(),
    mode: localRefSchema("mode"),
    region,
    item: placementItem,
    order: z.number().optional(),
    addableIn: z.array(region).optional(),
    movableTo: z.array(region).optional(),
    ...presentation,
  })
  .strict()
  .superRefine((value, ctx) => {
    if (value.movableTo && !value.movableTo.includes(value.region))
      ctx.addIssue({ code: "custom", path: ["movableTo"], message: "an array including the initial region" });
  });
export const modeDeclarationSchema = z
  .object({
    id: z.string(),
    ref: localRefSchema("mode"),
    label: localizableStringSchema,
    icon: z.string().optional(),
    regions: z.array(region),
    floatingPanels: z.enum(["visible", "hidden"]).optional(),
    canFullscreen: z.boolean().optional(),
    singleHeader: z.boolean().optional(),
    defaultTheme: localRefSchema("theme").optional(),
    chrome: z
      .object(
        Object.fromEntries(
          ["nav", "sidenav", "activity", "status"].map((key) => [
            key,
            z.union([z.literal(false), localRefSchema("view")]).optional(),
          ]),
        ),
      )
      .strict()
      .optional(),
    regionSettings: z.record(z.string(), regionSettingsSchema.strict()).optional(),
  })
  .strict()
  .superRefine((value, ctx) => {
    for (const key of Object.keys(value.regionSettings ?? {})) {
      if (key !== "sidenav" && !value.regions.includes(key as z.infer<typeof region>))
        ctx.addIssue({ code: "custom", path: ["regionSettings", key], message: "a declared region or sidenav" });
    }
  });
