import type { ControlsQueryResult, ControlValueMap } from "@pstdio/sdk/extensions";
import type { ParamValue } from "@pstdio/ui/param-editor";
import { controlValueSchema } from "pst-api-contracts";
import { type Dispatch, type SetStateAction, useEffect, useRef } from "react";
import type { RegisteredControlsRendererContribution, ResourceRef, WorkbenchCore } from "../../model";
import { runUserAction } from "../../model/shared/run-user-action";
import { collectionReadIdentity, type useCollectionOperations } from "../use-collection-operations";
import { type ControlsViewState, rejectControlChange, withoutKey } from "./control-draft";
import type { useLiveControls } from "./use-live-controls";

interface ControlWritesInput {
  workbench: WorkbenchCore;
  contribution: RegisteredControlsRendererContribution;
  resource: ResourceRef | undefined;
  query: Parameters<typeof collectionReadIdentity>[0];
  rowId: string;
  mutations: ReturnType<typeof useCollectionOperations>;
  state: ControlsViewState;
  setState: Dispatch<SetStateAction<ControlsViewState>>;
  savedValues: (result: ControlsQueryResult | undefined) => ControlValueMap;
  live: ReturnType<typeof useLiveControls>;
}

export const writeOptions = { refreshAfterHandlerFailure: true };

const controlName = ({ params, groups }: ControlsViewState, id: string) =>
  [...params, ...groups.flatMap((group) => group.params)].find((param) => param.id === id)?.name;

/** Shows each change at once and saves it behind the view. */
export const useControlWrites = (input: ControlWritesInput) => {
  const { workbench, contribution, resource, query, rowId, mutations, state, setState, savedValues, live } = input;
  const revisions = useRef(0);
  const latest = useRef<Record<string, number>>({});
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const save = async (id: string, value: ControlValueMap[string], revision: number) => {
    const name = controlName(state, id);
    const values = { ...state.values, [id]: value };
    const onRejected = (error: unknown) => {
      // Without its control, a rejected change stays in the workbench's recovery notices.
      if (!mounted.current || !name) return false;
      const settled = workbench.views.reads.peek<ControlsQueryResult>(collectionReadIdentity(query))?.data;
      const message = error instanceof Error ? error.message : String(error);
      setState((previous) => rejectControlChange(previous, { id, revision, saved: savedValues(settled), message }));
      return true;
    };
    try {
      await mutations.submit(
        { rowId, attributes: { [id]: value } },
        () => contribution.updateValue!({ controlId: id, value, values, resource }),
        { ...writeOptions, title: name, onRejected },
      );
    } finally {
      if (latest.current[id] === revision) live.finish(id);
    }
    setState((previous) =>
      previous.changed[id] === revision ? { ...previous, changed: withoutKey(previous.changed, id) } : previous,
    );
  };

  return {
    change(id: string, raw: ParamValue) {
      const value = controlValueSchema.parse(raw);
      const revision = ++revisions.current;
      // The command runs outside the setState updater: React may invoke updaters
      // twice (StrictMode), which would double-execute the update command.
      latest.current[id] = revision;
      if (contribution.updateValue) {
        live.edit(id, value);
        void runUserAction(workbench, controlName(state, id) ?? "Update value", () => save(id, value, revision));
      }
      setState((previous) => ({
        ...previous,
        values: { ...previous.values, [id]: value },
        changed: { ...previous.changed, [id]: revision },
        error: undefined,
        fieldErrors: withoutKey(previous.fieldErrors, id),
      }));
    },
    /** A change in progress, such as a slider someone is dragging. Without a value, it ended unchanged. */
    preview(id: string, raw: ParamValue | undefined) {
      latest.current[id] = ++revisions.current;
      if (raw === undefined) live.finish(id);
      else live.edit(id, controlValueSchema.parse(raw));
    },
    dismissError(id: string) {
      setState((previous) => ({ ...previous, fieldErrors: withoutKey(previous.fieldErrors, id) }));
    },
  };
};
