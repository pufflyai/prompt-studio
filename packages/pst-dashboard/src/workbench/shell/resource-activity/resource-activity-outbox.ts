import type {
  PublishResourceActivity,
  ResourceActivityAttachment,
  ResourceActivityEntry,
  ResourceRef,
} from "@pstdio/sdk/extensions";
import { resourceKey } from "@pstdio/sdk/extensions";
import type { WorkbenchCore } from "../../model";
import type { ResourceActivityBinding } from "../../model/registries/resources/resource-activity";

import type { ComposerReferences } from "../resource-links/composer-references";

/** A comment shown in the feed before its save finishes; it keeps its entry until a read loads it. */
export interface ActivityPost {
  input: PublishResourceActivity;
  attachments: ResourceActivityAttachment[];
  createdAt: string;
  entry?: ResourceActivityEntry;
  error?: string;
}
const pendingPrefix = "pending:";
const caches = new WeakMap<WorkbenchCore, Map<string, ReturnType<typeof createOutbox>>>();
const createOutbox = (resource: ResourceRef) => {
  let posts: readonly ActivityPost[] = [];
  const senders = new Map<string, () => Promise<ResourceActivityEntry>>();
  const listeners = new Set<() => void>();
  const update = (key: string, change: Partial<ActivityPost>) => {
    posts = posts.map((post) => (post.input.key === key ? { ...post, ...change } : post));
    for (const listener of listeners) listener();
  };
  // Saves in one thread run in send order, so the server's timestamps keep that order; threads save in parallel.
  const lanes = new Map<string, Promise<unknown>>();
  const lane = ({ replyToId, reviewFinding }: PublishResourceActivity) =>
    replyToId ?? (reviewFinding ? `finding:${reviewFinding.reviewId}:${reviewFinding.index}` : "");
  const run = async (key: string) => {
    const publish = senders.get(key);
    const post = posts.find((item) => item.input.key === key);
    if (!publish || !post) return;
    update(key, { error: undefined });
    const name = lane(post.input);
    const previous = lanes.get(name);
    const saving = previous ? previous.then(publish) : publish();
    const tail = saving.catch(() => undefined);
    lanes.set(name, tail);
    void tail.then(() => {
      if (lanes.get(name) === tail) lanes.delete(name);
    });
    try {
      const entry = await saving;
      senders.delete(key);
      update(key, { entry });
      return entry;
    } catch (error) {
      update(key, { error: error instanceof Error ? error.message : String(error) });
    }
  };
  const remove = (keep: (post: ActivityPost) => boolean) => {
    const next = posts.filter(keep);
    if (next.length === posts.length) return;
    for (const post of posts) if (!keep(post)) senders.delete(post.input.key);
    posts = next;
    for (const listener of listeners) listener();
  };
  return {
    get: () => posts,
    /** Shows the comment at once and saves it in the background; a retry reuses the key so it cannot duplicate. */
    send: (
      api: ResourceActivityBinding["api"],
      input: PublishResourceActivity,
      attachments = [] as ActivityPost["attachments"],
      references?: ComposerReferences,
    ) => {
      const prepare = input.body.includes("#") && references?.captureActivity(input.body);
      senders.set(input.key, async () => {
        if (!prepare) return api.publish(resource, input);
        const prepared = await prepare();
        const entry = await api.publish(resource, { ...input, body: prepared.text });
        references?.posted(prepared.targets, entry.sessionId);
        return entry;
      });
      posts = [...posts, { input, attachments, createdAt: new Date().toISOString() }];
      return run(input.key);
    },
    retry: (key: string) => run(key),
    discard: (key: string) => remove((post) => post.input.key !== key),
    /** Drops posts whose saved entry a read has loaded. */
    settle: (loaded: ReadonlySet<string>) => remove((post) => !post.entry || !loaded.has(post.entry.id)),
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
};
/** Posts survive remounts per resource and retire with the workbench. */
export const resourceActivityOutbox = (workbench: WorkbenchCore, resource: ResourceRef) => {
  let cache = caches.get(workbench);
  if (!cache) {
    cache = new Map();
    caches.set(workbench, cache);
  }
  const identity = resourceKey(resource);
  let outbox = cache.get(identity);
  if (!outbox) {
    outbox = createOutbox(resource);
    cache.set(identity, outbox);
  }
  return outbox;
};
export const isPendingActivity = (entry: ResourceActivityEntry) => entry.id.startsWith(pendingPrefix);
/** The entry a post renders as: its saved entry, or a local stand-in until the save returns. */
export const activityPostEntry = (
  post: ActivityPost,
  resource: ResourceRef,
  author: ResourceActivityEntry["author"],
): ResourceActivityEntry =>
  post.entry ?? {
    id: `${pendingPrefix}${post.input.key}`,
    resource: {
      type: resource.type,
      id: resource.id,
      projectId: resource.projectId ?? "",
      extensionId: resource.extensionId ?? "",
    },
    kind: "comment",
    body: post.input.body,
    author,
    createdAt: post.createdAt,
    replyToId: post.input.replyToId,
    reviewFinding: post.input.reviewFinding,
    quote: post.input.quote,
    passage: post.input.passage,
    resolved: false,
    attachments: post.attachments,
  };
