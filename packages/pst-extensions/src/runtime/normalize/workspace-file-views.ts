import { contributionRefId, workspacePages, workspaceViews } from "@pstdio/sdk/extensions";
import type { Accumulator, RegistryIndex } from "./accumulator";

// Older hosts validate each extension alone and reject tabs that depend on
// another package. Connect the moved public views only after both are present.
export const connectWorkspaceFileViews = (runtime: Accumulator, index: RegistryIndex) => {
  const page = runtime.pages.find(({ id }) => id === contributionRefId(workspacePages.files));
  const main = page?.contribution.main;
  if (!page || main?.kind !== "view" || main.view.extensionId !== page.extensionId || main.view.id !== "folder") return;
  const file = index.viewIds.get(contributionRefId({ ...workspaceViews.file, extensionId: "pstdio.files" }));
  if (!file || file.contribution.body.kind !== "file") return;
  const fileRef = file.contribution.ref;
  page.contribution = { ...page.contribution, main: { ...main, view: workspaceViews.file } };

  // Preserve references embedded in third-party extensions built before the
  // split. Both identities use the same Files handlers, including their owner.
  for (const ref of [workspaceViews.file, workspaceViews.tree]) {
    const id = contributionRefId(ref);
    const target = index.viewIds.get(contributionRefId({ ...ref, extensionId: file.extensionId }));
    if (!target || index.viewIds.has(id)) continue;
    const alias = {
      ...target,
      id,
      name: page.name,
      extensionId: page.extensionId,
      contribution: { ...target.contribution, ref },
    };
    index.viewIds.set(id, alias);
    runtime.views.push(alias);
  }

  for (const view of runtime.views) {
    if (view.extensionId !== page.extensionId || !["folder", "workspace"].includes(view.localId)) continue;
    const body = view.contribution.body;
    if (body.kind !== "tabs" || body.tabs.some((tab) => tab.id === "files")) continue;
    const files = { id: "files", title: file.contribution.title, icon: "files", view: fileRef };
    // Folder details are a standalone fallback. Keep other tabs contributed by older Workspaces releases.
    const tabs = view.localId === "folder" ? body.tabs.filter((tab) => tab.id !== "overview") : body.tabs;
    view.contribution = { ...view.contribution, body: { ...body, tabs: [files, ...tabs] } };
  }
};
