import type { ViewContribution } from "@pstdio/sdk/extensions";
import { viewChildSchema } from "pst-api-contracts";
import { z } from "zod";
import { createDiagnostic } from "../diagnostics";
import type { LoadedExtensionSource } from "../loader";
import type { Accumulator } from "./accumulator";
import { localRefSchema } from "./navigation-declaration";

type Child = z.infer<typeof viewChildSchema>;
interface Problem {
  path: PropertyKey[];
  expected: string;
}

const maxChildren = 64;
const liveSchema = z.strictObject({
  kind: z.literal("live"),
  query: z.custom((value) => typeof value === "function", "Expected a query function"),
  refreshEvents: z
    .array(z.union([z.string().regex(/\./), localRefSchema("event")], "Expected a namespaced event or event reference"))
    .optional(),
});

// Untyped extensions reach this code, so a rejected child can have any shape.
const childName = (child: unknown) => {
  const { kind, id, command, view } = (child ?? {}) as {
    kind?: unknown;
    id?: unknown;
    command?: { id?: unknown };
    view?: { id?: unknown };
  };
  if (kind === "action") return `action "${command?.id}"`;
  if (kind === "panel") return `panel "${id}"`;
  if (kind === "views") return "Views";
  if (kind === "filters") return "Filters";
  if (kind === "activity") return "Activity";
  if (kind === "include") return `included view "${view?.id}"`;
  return kind === "live" ? "Live" : "element";
};

const parseChild = (child: unknown) => {
  try {
    const live = (child as { kind?: unknown } | null)?.kind === "live";
    const result = live ? liveSchema.safeParse(child) : viewChildSchema.safeParse(child);
    if (result.success) {
      const data: Child = live ? { kind: "live" } : structuredClone(result.data as Child);
      return { data };
    }
    const [issue] = result.error.issues;
    return { path: issue.path, expected: issue.message };
  } catch (error) {
    return { path: [], expected: error instanceof Error ? error.message : String(error) };
  }
};

const findContentProblem = (content: unknown) => {
  if (!Array.isArray(content)) return "Expected a list of view elements";
  if (content.length > maxChildren) return `Expected at most ${maxChildren} view elements, found ${content.length}`;
  const bodies = content.filter((child) => child?.kind === "body").length;
  return bodies === 1 ? undefined : `Expected the view body exactly once, found ${bodies}`;
};

export const readContent = (source: LoadedExtensionSource, runtime: Accumulator, view: ViewContribution) => {
  if (view.content === undefined) return;
  const { definition, manifest, sourcePath } = source;
  const report = (dropped: string, { path, expected }: Problem) => {
    const fieldPath = ["views", view.id, "content", ...path].join(".");
    runtime.diagnostics.push(
      createDiagnostic({
        code: "invalid_view_content",
        message: `Extension "${manifest.id}" view "${view.id}" dropped ${dropped}, field "${fieldPath}": ${expected}`,
        extensionId: manifest.id,
        sourcePath,
        metadata: { contributionId: view.id, fieldPath, expected },
      }),
    );
  };
  const contentProblem = findContentProblem(view.content);
  if (contentProblem) return report("its composed content", { path: [], expected: contentProblem });

  const owns = (ref: { id: string; extensionId?: string }, items: readonly { id: string }[] | undefined) =>
    (!ref.extensionId || ref.extensionId === manifest.id) &&
    Array.isArray(items) &&
    items.some((item) => item?.id === ref.id);
  const panels = new Set<string>();
  const findViewProblem = (ref: { id: string; extensionId?: string }) =>
    !owns(ref, definition.views) || ref.id === view.id
      ? { path: ["view"], expected: `Expected another view of this extension, not "${ref.id}"` }
      : undefined;
  const findPanelProblem = (panel: Extract<Child, { kind: "panel" }>) => {
    if (panels.has(panel.id)) return { path: ["id"], expected: `Panel id "${panel.id}" is already used in this view` };
    const problem = findViewProblem(panel.view);
    if (!problem) panels.add(panel.id);
    return problem;
  };
  const collection = ["kanban", "resourceList", "dataTable"].includes(view.body?.kind);
  const placed = new Set<string>();
  const findActivityProblem = () => {
    if (placed.has("activity")) return { path: [], expected: "Use one Activity per view" };
    placed.add("activity");
  };
  const findBarProblem = ({ kind }: Child) => {
    if (!collection) return { path: [], expected: "Use Views and Filters with a board, list or table" };
    if (placed.has(kind)) return { path: [], expected: "Place Views and Filters once each" };
    placed.add(kind);
  };
  const findActionProblem = (child: Extract<Child, { kind: "action" }>) => {
    if (!owns(child.command, definition.commands))
      return { path: ["command"], expected: `Expected a command of this extension, not "${child.command.id}"` };
    const { subject } = child;
    if (typeof subject === "string" || owns(subject, definition.resourceKinds)) return;
    if (subject.extensionId === "pstdio" && ["session", "workspace"].includes(subject.id)) return;
    const kind = subject.extensionId ? `${subject.extensionId}.${subject.id}` : subject.id;
    return {
      path: ["subject"],
      expected: `Action subject "${kind}" is not supported; use "view", "selection", a session, a workspace or a resource kind of this extension`,
    };
  };
  const findReferenceProblem = (child: Child) => {
    if (child.kind === "views" || child.kind === "filters") return findBarProblem(child);
    if (child.kind === "activity") return findActivityProblem();
    if (child.kind === "panel") return findPanelProblem(child);
    if (child.kind === "include") return findViewProblem(child.view);
    if (child.kind === "action") return findActionProblem(child);
  };

  // Registration reads the first Live, so a later one is always the extra.
  const firstLive = view.content.findIndex((child) => child?.kind === "live");
  const content: Child[] = [];
  for (const [index, child] of view.content.entries()) {
    const parsed = parseChild(child);
    let problem: Problem | undefined = parsed.data ? findReferenceProblem(parsed.data) : parsed;
    if (child?.kind === "live" && index !== firstLive) problem = { path: [], expected: "Use one Live per view" };
    if (problem) report(childName(child), { ...problem, path: [index, ...problem.path] });
    else if (parsed.data) content.push(parsed.data);
  }
  // An invalid body leaves nothing to arrange the controls around, so the view renders on its own.
  return content.some((child) => child.kind === "body") ? content : undefined;
};
