import type { ChatDraft } from "@pstdio/sdk/extensions";
import { chatDraftSchema } from "pstdio-api-contracts";
import type { WorkbenchStorageLike } from "../../persistence/local-storage-persistence-helpers";
import { restoreReferenceSelections, savedReferenceSelections } from "../../shell/resource-links/composer-references";

const draftStorageKey = (key: string) => `pstdio-workbench:chat-draft:${key}`;

const resolveStorage = (storage: WorkbenchStorageLike | undefined) => {
  if (storage) return storage;
  try {
    return globalThis.localStorage ?? undefined;
  } catch {
    return undefined;
  }
};

// Control values alone are not a draft, so a sent or emptied draft leaves nothing behind.
const isEmpty = (draft: ChatDraft) => !draft.text && !draft.attachments.length;

const readDraft = (storage: WorkbenchStorageLike | undefined, key: string) => {
  const raw = storage?.getItem(draftStorageKey(key));
  if (!raw) return undefined;
  try {
    // Older releases stored a restore list with the draft; parsing drops it.
    const saved = JSON.parse(raw);
    const draft = chatDraftSchema.parse(saved);
    const offsets = saved.skillOffsets;
    return {
      draft,
      references: saved.references as unknown,
      offsets: Array.isArray(offsets) && offsets.every(Number.isSafeInteger) ? offsets : undefined,
    };
  } catch {
    return undefined;
  }
};

// The newest view of a conversation owns its draft; a replaced one stops writing.
const owners = new WeakMap<WorkbenchStorageLike, Map<string, symbol>>();

/** One unsent draft per conversation, kept on this device. */
export const createLocalChatDraft = (key: string, input?: WorkbenchStorageLike) => {
  const storage = resolveStorage(input);
  const storageKey = draftStorageKey(key);
  let referenceDraft: object | undefined;
  let choices: { text: string; offsets: number[] } | undefined;
  const owner = Symbol(key);
  const scoped = storage && (owners.get(storage) ?? new Map<string, symbol>());
  if (storage && scoped) {
    owners.set(storage, scoped);
    scoped.set(storageKey, owner);
  }
  return {
    skills: {
      getSkillOffsets: (text: string) => (choices?.text === text ? choices.offsets : undefined),
      setSkillOffsets(text: string, offsets: number[]) {
        choices = offsets.length ? { text, offsets } : undefined;
      },
    },
    read(source?: { session: object; projectId: string }) {
      const saved = readDraft(storage, key);
      if (source) {
        referenceDraft = source.session;
        if (saved) restoreReferenceSelections(source.session, saved.draft.text, source.projectId, saved.references);
      }
      if (saved?.offsets) choices = { text: saved.draft.text, offsets: saved.offsets };
      return saved?.draft;
    },
    // Written on every change, as desktop layout is, so quitting right after typing keeps it.
    // The desktop main process batches the disk writes.
    save(draft: ChatDraft) {
      if (!storage || scoped?.get(storageKey) !== owner) return;
      if (isEmpty(draft)) storage.removeItem?.(storageKey);
      else
        storage.setItem(
          storageKey,
          JSON.stringify({
            ...draft,
            skillOffsets: choices?.text === draft.text ? choices.offsets : undefined,
            references: referenceDraft ? savedReferenceSelections(referenceDraft, draft.text) : undefined,
          }),
        );
    },
    dispose() {
      if (scoped?.get(storageKey) === owner) scoped.delete(storageKey);
    },
  };
};

/** Only a conversation without a draft can be seeded; typed work always wins. */
export const seedLocalChatDraft = (key: string, draft: ChatDraft, input?: WorkbenchStorageLike) => {
  const storage = resolveStorage(input);
  if (!storage) throw new Error("Draft storage is unavailable.");
  const storageKey = draftStorageKey(key);
  if (storage.getItem(storageKey) !== null) throw new Error("The conversation already has a draft.");
  const raw = JSON.stringify(chatDraftSchema.parse(draft));
  storage.setItem(storageKey, raw);
  return () => {
    if (storage.getItem(storageKey) === raw) storage.removeItem?.(storageKey);
  };
};
