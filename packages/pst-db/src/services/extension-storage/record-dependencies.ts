import type { AssetStore, StorageObserver } from "pst-sync";
import type { NumberChange } from "./resource-number-records";
import type { StorageDiagnostics } from "./storage-diagnostics";

export interface RecordDependencies {
  /** Notifies owner watchers after a commit. */
  changed: (recordIds?: readonly string[]) => void;
  nativeChanged?: (keys: string[]) => void;
  numbersChanged?: (events: NumberChange[]) => void;
  observer?: StorageObserver;
  assets?: AssetStore;
  diagnostics?: StorageDiagnostics;
}
