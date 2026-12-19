import type { SqliteDbClient } from "../db/connection.sqlite";
import type { LocalResourceKind, LocalResourceLinks } from "./local-resource-links";
import { withSessionOperation, withWorkspaceOperation } from "./session-operations";

type Source = { id: string; project_id: string | null };

export const admitLocalSource = <T>(
  links: LocalResourceLinks,
  kind: LocalResourceKind,
  source: Source,
  run: () => Promise<T>,
  options?: { create?: boolean },
) =>
  source.project_id
    ? links.withSourceAdmission(
        { type: kind, id: source.id, projectId: source.project_id, extensionId: "pstdio" },
        run,
        options,
      )
    : run();

/** Custom create/file/removal paths acquire their own outer ownership before calling admission. */
export const createLocalSourceMutations = (input: {
  db: SqliteDbClient;
  kind: LocalResourceKind;
  links: LocalResourceLinks;
  get(id: string): Source | null;
  custom: readonly string[];
}) => {
  const operation = input.kind === "session" ? withSessionOperation : withWorkspaceOperation;
  const custom = new Set(input.custom);
  return async <T>(name: string, args: unknown[], run: () => Promise<T>) => {
    if (/^(get|list|query|find|has|count|active|page)/.test(name) || custom.has(name)) return run();
    const first = args[0];
    const id = typeof first === "string" ? first : (first as { id?: unknown } | null)?.id;
    if (typeof id !== "string") throw new Error("Source mutation requires its source identity");
    return operation(input.db, id, async () => {
      const source = input.get(id);
      return source ? admitLocalSource(input.links, input.kind, source, run) : run();
    });
  };
};
