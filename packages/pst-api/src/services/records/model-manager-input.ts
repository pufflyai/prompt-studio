import { join } from "node:path";
import { ownerKey, position } from "./identity";
import type { RecordReadModelManagerInput } from "./read-model-types";
import { createRecordReadModelManager } from "./read-models";
import type { AppRecordsInput } from "./types";

const unavailableModels = () => {
  throw Object.assign(new Error("model_source_changed: Runtime declaration owner is unavailable"), {
    code: "model_source_changed",
  });
};

export const createManagerReadModels = (
  input: Pick<AppRecordsInput, "readModels"> & Pick<RecordReadModelManagerInput, "open" | "assertOwner">,
) =>
  createRecordReadModelManager({
    open: input.open,
    assertOwner: input.assertOwner,
    observe: (owner, handle) =>
      position(`${ownerKey(owner)}:${owner.ownerId}`, handle.store.meta(), handle.local.snapshot()),
    declarations: input.readModels?.declarations ?? {
      capture: unavailableModels,
      check: unavailableModels,
      watch: unavailableModels,
    },
    inputs: input.readModels?.inputs,
    valueRoot(owner, handle) {
      input.assertOwner(owner);
      return handle.store.path === ":memory:"
        ? undefined
        : join(`${handle.store.path}.values`, "read-models", owner.ownerId);
    },
  });
