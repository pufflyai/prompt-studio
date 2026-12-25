import type { EndpointApp } from "../../../test-utils/test-with-app";

// The Records provider keeps each edge in the item's declared refs field.
export async function seedLinkedItems(
  app: EndpointApp,
  projectId: string,
  ownerId: string,
  kind: string,
  ids: string[],
) {
  if (app.deps.extensionApiMode.storage === "legacy") return;
  const service = app.deps.recordsService!;
  const owner = { projectId, ownerId };
  await service.registerKinds({ ...owner, kinds: { [kind]: { refs: "links" } } });
  await service
    .forOwner(owner)
    .commit({ operationId: crypto.randomUUID(), edits: ids.map((id) => ({ kind, id, replace: {} })) });
}
