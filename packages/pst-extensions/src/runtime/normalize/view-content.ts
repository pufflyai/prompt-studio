import type { ViewContribution } from "@pstdio/sdk/extensions";
import { viewContentSchema } from "pst-api-contracts";
import { z } from "zod";
import { createDiagnostic } from "../diagnostics";
import type { LoadedExtensionSource } from "../loader";
import type { Accumulator } from "./accumulator";
import { localRefSchema } from "./navigation-declaration";

const parseContent = (children: NonNullable<ViewContribution["content"]>) => {
  const live = children.filter((child) => child.kind === "live");
  if (live.length > 1) throw new Error("Use one live source per view");
  if (live.length)
    z.strictObject({
      kind: z.literal("live"),
      query: z.custom((v) => typeof v === "function"),
      refreshEvents: z.array(z.union([z.string().regex(/\./), localRefSchema("event")])).optional(),
    }).parse(live[0]);
  const snapshot = structuredClone(children.map((child) => (child.kind === "live" ? { kind: "live" } : child)));
  JSON.stringify(snapshot);
  return viewContentSchema.safeParse(snapshot);
};
export const readContent = (source: LoadedExtensionSource, runtime: Accumulator, view: ViewContribution) => {
  if (view.content === undefined) return;
  const { definition, manifest, sourcePath } = source;
  const invalid = (message: string) => {
    runtime.diagnostics.push(
      createDiagnostic({
        code: "invalid_view_content",
        message: `${view.id}: ${message}`,
        extensionId: manifest.id,
        sourcePath,
      }),
    );
    return undefined;
  };
  let parsed: ReturnType<typeof viewContentSchema.safeParse>;
  try {
    parsed = parseContent(view.content);
  } catch {
    return invalid("Expected serializable view content");
  }
  if (!parsed.success) return invalid(parsed.error.message);
  const owns = (ref: { id: string; extensionId?: string }, items: readonly { id: string }[] | undefined) =>
    (!ref.extensionId || ref.extensionId === manifest.id) &&
    Array.isArray(items) &&
    items.some((item) => item?.id === ref.id);

  const ids = new Set<string>();
  for (const child of parsed.data) {
    if (child.kind === "panel") {
      if (ids.has(child.id) || !owns(child.view, definition.views) || child.view.id === view.id)
        return invalid("Expected a unique child panel targeting another local view");
      ids.add(child.id);
    }
    if (child.kind !== "action") continue;
    if (!owns(child.command, definition.commands)) return invalid("Expected a local command");
    const subject = child.subject;
    if (typeof subject === "string" || owns(subject, definition.resourceKinds)) continue;
    if (subject.extensionId !== "pstdio" || !["session", "workspace"].includes(subject.id))
      return invalid("Expected a local or built-in resource");
  }
  return parsed.data;
};
