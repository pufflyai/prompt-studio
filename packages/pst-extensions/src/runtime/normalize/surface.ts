import { commandSourceSchema, localizableStringSchema, serializableJsonObjectSchema } from "pst-api-contracts";
import { isActionLayout, type SurfaceElement, type ViewNode } from "pst-api-contracts/extension-kernel";
import { z } from "zod";
import { createDiagnostic } from "../diagnostics";
import type { LoadedExtensionSource } from "../loader";
import type { Accumulator } from "./accumulator";
import { localRefSchema } from "./navigation-declaration";

const id = z.string().min(1);
const placement = z.enum(["first", "default", "last"]).optional();
const group = z.string().optional();
const when = z
  .strictObject({
    mode: z.union([localRefSchema("mode"), z.array(localRefSchema("mode"))]).optional(),
    view: z.union([localRefSchema("view"), z.array(localRefSchema("view"))]).optional(),
    resourceType: z.array(localRefSchema("resource-kind")).optional(),
    source: z.array(commandSourceSchema).optional(),
    metadata: serializableJsonObjectSchema.optional(),
  })
  .optional();

const surfaceSchema = z.array(
  z.discriminatedUnion("kind", [
    z.strictObject({
      kind: z.literal("action"),
      command: localRefSchema("command"),
      slot: z.strictObject({
        id,
        kind: z.literal("menu"),
        label: z.string().optional(),
        description: z.string().optional(),
        metadata: serializableJsonObjectSchema.optional(),
      }),
      layout: z.custom<ViewNode[]>(isActionLayout),
      icon: z.string().optional(),
      label: localizableStringSchema.optional(),
      group,
      placement,
      presentation: z.enum(["menu-item", "button", "icon-button"]).optional(),
      when,
      disabledWhen: when,
      disabledReason: localizableStringSchema.optional(),
      params: serializableJsonObjectSchema.optional(),
    }),
    z.strictObject({
      kind: z.literal("resource"),
      resource: localRefSchema("resource-kind"),
      id,
      placement: z.enum(["context-menu", "header-primary", "header-overflow"]),
      access: z.enum(["public", "owner"]),
      label: localizableStringSchema.optional(),
      order: z.number().optional(),
    }),
    z.strictObject({
      kind: z.literal("panel"),
      id,
      owner: localRefSchema("view"),
      view: localRefSchema("view"),
      side: z.enum(["left", "right", "bottom"]),
      group,
      placement,
      hostTreeHeader: z.enum(["default", "none"]).optional(),
      hostTreeFooter: z.enum(["default", "none"]).optional(),
    }),
  ]),
);

const hasLegacySlot = (
  definition: LoadedExtensionSource["definition"],
  element: Extract<SurfaceElement, { kind: "resource" }>,
) => {
  const legacy = definition.resourceKinds?.find((r) => r?.id === element.resource.id)?.menuSlots;
  return Array.isArray(legacy)
    ? legacy.some((slot) => slot?.id === element.id)
    : Object.hasOwn(legacy ?? {}, element.id);
};

// Resolve only references owned by this extension. Command slots may still target
// a public resource supplied by another extension, subject to normal ownership checks.
export const readSurface = (source: LoadedExtensionSource, runtime: Accumulator): SurfaceElement[] => {
  const { definition, manifest, sourcePath } = source;
  const invalid = (message: string) => {
    runtime.diagnostics.push(
      createDiagnostic({ code: "invalid_extension_surface", message, extensionId: manifest.id, sourcePath }),
    );
    return [];
  };
  let surface: ReturnType<typeof surfaceSchema.safeParse>;
  try {
    // Snapshot once. Both structured cloning and the workbench JSON transport must succeed.
    const snapshot = structuredClone(definition.surface);
    JSON.stringify(snapshot);
    surface = surfaceSchema.safeParse(snapshot);
  } catch {
    return invalid("Surface must contain serializable action and panel data");
  }
  if (!surface.success) return invalid(surface.error.message);
  const owns = (ref: { id: string; extensionId?: string }, items: readonly { id: string }[] | undefined) =>
    (!ref.extensionId || ref.extensionId === manifest.id) &&
    Array.isArray(items) &&
    items.some((item) => item?.id === ref.id);
  const targets = new Set<string>();
  for (const element of surface.data) {
    if (element.kind === "action" && !owns(element.command, definition.commands))
      return invalid("Action must reference a local command");
    if (element.kind === "panel" && (!owns(element.owner, definition.views) || !owns(element.view, definition.views)))
      return invalid("ViewPanel needs local views");
    if (element.kind === "resource") {
      if (!owns(element.resource, definition.resourceKinds))
        return invalid("ResourceActions must reference a local resource kind");
      const key = JSON.stringify([element.resource.id, element.id]);
      if (targets.has(key) || hasLegacySlot(definition, element)) return invalid("Duplicate resource action slot");
      targets.add(key);
    }
  }
  return surface.data;
};
