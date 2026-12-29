import { and, eq, sql } from "drizzle-orm";
import type { DbClient } from "../../../db/connection.pglite";
import { workspaces } from "../../../db/schemas.pg";
import { createLegacyAnchorMutations, workspaceColumns, writeLegacyResourceLinks } from "../legacy-resource-links";
import { buildWorkspaceRecord, type CreateInput, nextWorkspaceShorthand } from "./workspace-record";

type BeforeInsert = (row: { id: string; project_id: string | null }) => Promise<void>;

export const createWorkspacesDBService = (db: DbClient) => {
  const create = async (input: CreateInput, beforeInsert?: BeforeInsert) => {
    const shorthandBase = input.shorthand_base;
    if (!shorthandBase) throw new Error("Workspace creation requires shorthand_base");

    const existingWorkspaces = await db
      .select({ workspace_shorthand: workspaces.workspace_shorthand })
      .from(workspaces)
      .where(
        and(
          eq(workspaces.project_id, input.project_id),
          sql`${workspaces.workspace_shorthand} like ${`${shorthandBase}_A%`}`,
        ),
      );

    const shorthand = nextWorkspaceShorthand(
      shorthandBase,
      existingWorkspaces.map((workspace) => workspace.workspace_shorthand),
    );

    const record = buildWorkspaceRecord({
      project_id: input.project_id,
      shorthand,
      name: input.name,
      branch: input.branch,
      root_path: input.root_path,
      anchors: input.anchors,
      provider_id: input.provider_id,
      provider_params_json: input.provider_params_json,
      provider_state: input.provider_state,
      provider_operation_id: input.provider_operation_id,
      provider_operation_kind: input.provider_operation_kind,
    });

    await beforeInsert?.(record);
    const created = await db.transaction(async (tx) => {
      await tx.insert(workspaces).values(record);
      await writeLegacyResourceLinks(tx, "workspace", record, input.anchors ?? []);
      const [row] = await tx.select(workspaceColumns).from(workspaces).where(eq(workspaces.id, record.id));
      return row!;
    });
    return created;
  };

  return {
    create,
    ...createLegacyAnchorMutations(db, "workspace", async (tx, id) => {
      const [row] = await tx.select(workspaceColumns).from(workspaces).where(eq(workspaces.id, id));
      return row!;
    }),
  };
};
