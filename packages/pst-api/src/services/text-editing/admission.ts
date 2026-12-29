import { createHash } from "node:crypto";
import { nativeFileContentSchema } from "pst-api-contracts";
import { canonicalExtensionId } from "pst-api-contracts/extension-host";
import { canonicalRuntimeId } from "pst-extensions";
import { textFailure } from "./errors";
import type { TextConnection, TextEditingDeps, TextGrant } from "./types";

export const validateTextPresentation = async (deps: TextEditingDeps, connection: TextConnection) => {
  if (connection.disposed) throw textFailure("session_closed", "This text placement is closed");
  if (connection.input.kind !== "placement" || !connection.input.viewId) return;
  const catalog = await deps.catalog.get(connection.projectId);
  const viewId = canonicalRuntimeId(catalog.runtime, connection.input.viewId);
  connection.input = { ...connection.input, viewId };
  const view = catalog.runtime.views.find((view) => view.id === viewId);
  if (
    catalog.stale ||
    !view ||
    view.contribution.body.kind !== "webview" ||
    !view.contribution.body.capabilities?.some((cap) => cap === "editing.text" || cap === "editing.text@1")
  )
    throw textFailure("capability_denied", "This presentation cannot use text editing");
  connection.extensionId = view.extensionId;
};
const selectedPresentation = (
  loaded: Pick<Awaited<ReturnType<TextEditingDeps["documents"]["resolveSource"]>>, "content" | "owner">,
) => {
  const content = nativeFileContentSchema.parse(loaded.content);
  if (content.textEditor && !content.textDocument)
    throw textFailure("grant_invalid", "A custom text editor needs a declared text source");
  return content.textEditor
    ? `${canonicalExtensionId(content.textEditor.extensionId ?? loaded.owner.extensionId)}.view.${content.textEditor.id}`
    : undefined;
};
export const validateTextSelection = (
  connection: TextConnection,
  target: TextGrant["target"],
  loaded: Pick<Awaited<ReturnType<TextEditingDeps["documents"]["resolveSource"]>>, "owner" | "content">,
) => {
  if (
    "fileRendererId" in target &&
    connection.input.kind === "placement" &&
    selectedPresentation(loaded) !== connection.input.viewId
  )
    throw textFailure("capability_denied", "The source owner selected a different text presentation");
};
export const grantTextSource = async (
  deps: TextEditingDeps,
  connection: TextConnection,
  target: TextGrant["target"],
) => {
  const loaded = await deps.documents.resolveSource({ ...target, projectId: connection.projectId });
  validateTextSelection(connection, target, loaded);
  const grant: TextGrant = {
    token: crypto.randomUUID(),
    target,
    documentKey: loaded.documentKey,
    generation: loaded.generation,
    ownerId: loaded.owner.extensionId,
    accessVersion: 0,
    editable: loaded.content.editable !== false,
  };
  connection.grants.set(grant.token, grant);
  return grant;
};
export const requireTextGrant = (connection: TextConnection, grant: TextGrant) => {
  if (connection.grants.get(grant.token) !== grant)
    throw textFailure("grant_invalid", "This source grant belongs to another placement");
};
export const validateTextGrant = async (
  deps: TextEditingDeps,
  connection: TextConnection,
  grant: TextGrant,
  writable = false,
) => {
  await validateTextPresentation(deps, connection);
  requireTextGrant(connection, grant);
  // Draft members and their editor share the grant. Order checks before awaiting the provider.
  const accessVersion = ++grant.accessVersion;
  const loaded = await deps.access({ ...grant.target, projectId: connection.projectId });
  if (
    loaded.documentKey !== grant.documentKey ||
    loaded.owner.extensionId !== grant.ownerId ||
    loaded.generation !== grant.generation
  )
    throw textFailure("source_retired", "This source lifetime has been retired");
  validateTextSelection(connection, grant.target, loaded);
  if (writable && (!grant.editable || loaded.content.editable === false))
    throw textFailure("source_read_only", "The text source is read only");
  return { accessVersion, editable: grant.editable && loaded.content.editable !== false };
};

export const textSourceIdentity = (connection: TextConnection, grant: TextGrant) =>
  createHash("sha256")
    .update(
      JSON.stringify([
        connection.projectId,
        grant.ownerId,
        grant.documentKey,
        ...(grant.generation === undefined ? [] : [grant.generation]),
      ]),
    )
    .digest("hex");
