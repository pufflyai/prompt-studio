import { z } from "zod";
import type { ViewChild } from "../extension-kernel/types/views";
import {
  isActionLayout,
  isViewPresentation,
  type ViewNode,
  type ViewPresentation,
  viewParts,
} from "../extension-kernel/view-presentation";
import { localizableStringSchema } from "./common";
import { regionSizeSchema } from "./placement-metadata";

const nativeKinds = Object.keys(viewParts).filter((kind) => kind !== "card") as ViewPresentation["kind"][];

// Describe the wire format for OpenAPI. Let the bounded validator traverse nested
// groups so that deeply nested input cannot exhaust the schema parser's stack.
const layoutSchema = z.array(
  z.union([
    z.string(),
    z.strictObject({
      direction: z.enum(["row", "column"]),
      children: z.array(z.unknown()).describe("Nested view parts or groups"),
    }),
  ]),
);

export const actionLayoutSchema: z.ZodType<ViewNode[]> = layoutSchema.refine(isActionLayout);

export const viewPresentationSchema: z.ZodType<ViewPresentation> = z
  .strictObject({
    kind: z.enum(nativeKinds),
    layout: layoutSchema,
    card: layoutSchema.optional(),
  })
  .refine(isViewPresentation);

const id = z.string().min(1);
export const localRefOf = <T extends string>(kind: T) =>
  z.strictObject({ id, kind: z.literal(kind), extensionId: id.optional() });
const conditionValue = z.union(
  [z.string(), z.number(), z.boolean(), z.null()],
  "Expected a string, number, boolean or null",
);
export const actionConditionSchema = z.strictObject({ metadata: z.record(z.string(), conditionValue) }).optional();
export const viewChildSchema: z.ZodType<Exclude<ViewChild, { kind: "live" }> | { kind: "live" }> = z.discriminatedUnion(
  "kind",
  [
    z.strictObject({ kind: z.literal("body") }),
    z.strictObject({ kind: z.enum(["views", "filters", "spacer", "activity"]) }),
    z.strictObject({ kind: z.literal("live") }),
    z.strictObject({ kind: z.literal("include"), view: localRefOf("view") }),
    z.strictObject({
      kind: z.literal("action"),
      command: localRefOf("command"),
      subject: z.union(
        [localRefOf("resource-kind"), z.enum(["selection", "view"])],
        'Expected "view", "selection" or a resource kind reference',
      ),
      icon: z.string().optional(),
      label: localizableStringSchema.optional(),
      variant: z.literal("primary").optional(),
      placement: z.enum(["header", "floating", "page", "menu"]).optional(),
      layout: actionLayoutSchema,
      when: actionConditionSchema,
      disabledWhen: actionConditionSchema,
      disabledReason: localizableStringSchema.optional(),
    }),
    z.strictObject({
      kind: z.literal("panel"),
      id,
      view: localRefOf("view"),
      side: z.enum(["left", "right"]),
      defaultOpen: z.boolean().optional(),
      toggle: z.enum(["header", "floating"]).optional(),
      size: regionSizeSchema.strict().optional(),
    }),
  ],
);
export const viewContentSchema = z
  .array(viewChildSchema)
  .max(64)
  .refine(
    (children) => children.filter((item) => item.kind === "body").length === 1,
    "Compose the view body exactly once",
  );
