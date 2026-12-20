import type { SettingsRegistry } from "../../model";
import { createWorkbenchStore } from "../../model/shared/store/workbench-store";

export interface SettingsDraft {
  title: string;
  inlineGroup?: string;
  saveLabel?: string;
  dirty: boolean;
  saving?: boolean;
  disabled?: boolean;
  save: () => void | Promise<void>;
  reset: () => void | Promise<void>;
}
interface Warning {
  title: string;
  saving: boolean;
  error?: string;
}
export const createSettingsLeaveGuard = () => {
  const drafts = new Set<SettingsDraft>();
  const projection = createWorkbenchStore<{ warning: Warning | null; actions?: SettingsDraft }>({
    name: "workbench.settings-leave",
    initialState: { warning: null },
  });
  let warning: Warning | null = null;
  let actions: SettingsDraft | undefined;
  let dirtyGroups = new Set<string>();
  // Save child edits before a parent change can invalidate their bindings.
  const dirtyDrafts = () =>
    [...drafts]
      .filter((draft) => draft.dirty)
      .sort((a, b) => Number(Boolean(b.inlineGroup)) - Number(Boolean(a.inlineGroup)));
  const changed = () => {
    const first = [...drafts][0];
    const groups = new Set(
      [...drafts].flatMap((draft) => (draft.dirty && draft.inlineGroup ? [draft.inlineGroup] : [])),
    );
    if (groups.size !== dirtyGroups.size || [...groups].some((id) => !dirtyGroups.has(id))) dirtyGroups = groups;
    actions = first
      ? {
          title: first.title,
          saveLabel: dirtyDrafts().find((draft) => draft.saveLabel)?.saveLabel,
          dirty: [...drafts].some((draft) => draft.dirty),
          saving: [...drafts].some((draft) => draft.saving),
          disabled: [...drafts].some((draft) => draft.dirty && draft.disabled),
          save: async () => {
            for (const draft of dirtyDrafts()) await draft.save();
          },
          reset: async () => {
            for (const draft of dirtyDrafts()) await draft.reset();
          },
        }
      : undefined;
    projection.setState({ warning, actions }, false, "updateSettingsLeave");
  };
  let resolve: ((leave: boolean) => void) | undefined;
  const publish = (next: Warning | null) => {
    warning = next;
    projection.setState({ warning, actions }, false, "updateSettingsLeave");
  };
  const finish = (leave: boolean) => {
    const complete = resolve;
    resolve = undefined;
    publish(null);
    complete?.(leave);
  };
  return {
    getSnapshot: () => warning,
    getActions: () => actions,
    getDirtyGroups: () => dirtyGroups,
    changed,
    subscribe: (listener: () => void) => projection.subscribe(listener),
    register(draft: SettingsDraft) {
      drafts.add(draft);
      changed();
      return () => {
        drafts.delete(draft);
        changed();
      };
    },
    isDirty: () => [...drafts].some((draft) => draft.dirty),
    request() {
      if (resolve || [...drafts].some((draft) => draft.saving)) return Promise.resolve(false);
      const dirty = [...drafts].find((draft) => draft.dirty);
      if (!dirty) return Promise.resolve(true);
      const pending = new Promise<boolean>((done) => {
        resolve = done;
      });
      publish({ title: dirty.title, saving: false });
      return pending;
    },
    stay() {
      if (!warning?.saving) finish(false);
    },
    async leave(save: boolean) {
      if (!resolve || warning?.saving) return;
      publish({ title: warning!.title, saving: true });
      try {
        for (const draft of dirtyDrafts()) {
          if (save) await draft.save();
          else await draft.reset();
        }
        finish(true);
      } catch (error) {
        publish({
          title: warning!.title,
          saving: false,
          error: error instanceof Error ? error.message : String(error),
        });
      }
    },
  };
};
const guards = new WeakMap<SettingsRegistry["store"], ReturnType<typeof createSettingsLeaveGuard>>();
export const settingsLeaveGuard = (workbench: { settings: SettingsRegistry }) => {
  let guard = guards.get(workbench.settings.store);
  if (!guard) {
    guard = createSettingsLeaveGuard();
    guards.set(workbench.settings.store, guard);
  }
  return guard;
};
