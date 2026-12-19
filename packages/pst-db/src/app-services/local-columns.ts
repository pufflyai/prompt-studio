import { getTableColumns, sql } from "drizzle-orm";
import type { ResourceAnchor } from "pstdio-api-contracts/extension-kernel";
import { files, sessions, workspaces } from "../db/schemas.sqlite";

// Links live in records files. The app adapter enriches these local rows through the link owner.
const noLocalAnchors = () =>
  sql<ResourceAnchor[]>`'[]'`.mapWith((value) => JSON.parse(String(value)) as ResourceAnchor[]).as("anchors_json");
const { workspace_id, ...sessionFields } = getTableColumns(sessions);
export const sessionColumns = { ...sessionFields, anchors_json: noLocalAnchors() };
export const workspaceColumns = { ...getTableColumns(workspaces), anchors_json: noLocalAnchors() };
const { owner, scope, path, ...fileFields } = getTableColumns(files);
export const fileColumns = fileFields;
