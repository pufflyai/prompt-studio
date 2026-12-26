import type { PublishResourceActivity, ResourceRef } from "@pstdio/sdk/extensions";
import { resourceKey } from "@pstdio/sdk/extensions";
import { useSyncExternalStore } from "react";
import type { WorkbenchCore } from "../../model";
import type { ResourceActivityBinding } from "../../model/registries/resources/resource-activity";
import { useComposerReferences } from "../resource-links/composer-references";
import { typingSender } from "./activity-typing";
import { type ActivityDraft, emptyActivityDraft, resourceActivityDraft } from "./resource-activity-drafts";
import { resourceActivityOutbox } from "./resource-activity-outbox";

export const useResourceActivityComposer = (
  workbench: WorkbenchCore,
  binding: ResourceActivityBinding,
  resource: ResourceRef,
  options: {
    replyToId?: string;
    reviewFinding?: PublishResourceActivity["reviewFinding"];
    onPublished?(): Promise<unknown>;
    onAction?(): void;
  } = {},
) => {
  const { replyToId, reviewFinding, onPublished, onAction } = options;
  const draftKey = reviewFinding ? `finding:${reviewFinding.reviewId}:${reviewFinding.index}` : replyToId;
  const store = resourceActivityDraft(workbench, resourceKey(resource), draftKey);
  const references = useComposerReferences(workbench, resource, store, true);
  const draft = useSyncExternalStore(store.subscribe, store.get, store.get);
  const changeDraft = (next: ActivityDraft) => {
    references?.prune(next.body);
    store.set(next);
  };
  const action = async <T>(run: () => Promise<T>, upload?: string) => {
    const lease = store.begin(upload);
    if (!lease) return;
    store.setError(undefined);
    onAction?.();
    try {
      return await run();
    } catch (error) {
      store.setError(error instanceof Error ? error.message : String(error));
    } finally {
      store.finish(lease);
    }
  };
  const attach = async (input: File | File[]) => {
    const files = Array.isArray(input) ? input : [input];
    if (!files.length) return;
    return action(
      async () => {
        for (const file of files) {
          try {
            const attachment = await binding.api.attach(resource, {
              name: file.name,
              mimeType: file.type || "application/octet-stream",
              data: new Uint8Array(await file.arrayBuffer()),
            });
            const current = store.get();
            changeDraft({ ...current, attachments: [...current.attachments, attachment], key: crypto.randomUUID() });
          } catch (error) {
            throw new Error(`Could not attach ${file.name}: ${error instanceof Error ? error.message : String(error)}`);
          }
        }
      },
      files.length === 1 ? files[0]!.name : `${files.length} files`,
    );
  };
  // Clear the draft and show the comment at once; it saves in the background, so the next can follow immediately.
  const publish = () => {
    const current = store.get();
    // An upload still running belongs to this draft, so it must finish before the draft can be sent.
    if (store.uploading() || (!current.body.trim() && !current.attachments.length)) return Promise.resolve(undefined);
    const input: PublishResourceActivity = {
      key: current.key,
      kind: "comment",
      body: current.body,
      replyToId,
      ...(reviewFinding ? { reviewFinding } : {}),
      attachmentIds: current.attachments.map((file) => file.id),
    };
    store.set(emptyActivityDraft());
    store.setError(undefined);
    onAction?.();
    return resourceActivityOutbox(workbench, resource)
      .send(binding.api, input, current.attachments, references)
      .then(async (entry) => {
        if (entry) await onPublished?.();
        return entry;
      });
  };
  return {
    createTypingSender: () => typingSender(binding, resource, draftKey ?? null),
    references,
    draft,
    attach,
    changeDraft,
    error: store.error(),
    clearError: () => store.setError(undefined),
    busy: store.busy(),
    uploading: store.uploading(),
    action,
    publish,
  };
};
