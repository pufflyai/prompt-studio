import type { PageLocation } from "@pstdio/sdk/extensions";
import type { Disposable } from "../../shared/disposable";
import type { PlacementDestination } from "../layout/placement-reconciliation";
import type { createPagePreparation } from "./page-preparation";
import type {
  WorkbenchPageContentState,
  WorkbenchPageOpenInput,
  WorkbenchPageRegistry,
  WorkbenchPageRegistryStoreState,
  WorkbenchPageResourceCodec,
} from "./page-registry-types";

export interface WorkbenchPageLocationCommitInput extends WorkbenchPageOpenInput {
  projectId: string;
  location: PageLocation;
  action: string;
  /** What pages show after a change that also affects closed ones, such as a removed resource. */
  pageStates?: Readonly<Record<string, WorkbenchPageContentState>>;
}

export interface WorkbenchPageRegistryInternals<Value> {
  resources: WorkbenchPageResourceCodec;
  prepare: ReturnType<typeof createPagePreparation<Value>>;
  publish(state: WorkbenchPageRegistryStoreState<Value>, action: string): void;
  onDidCommit(listener: () => void): Disposable;
  getPublishingState(): WorkbenchPageRegistryStoreState<Value>;
  connectRuntime(
    apply: (
      state: WorkbenchPageRegistryStoreState<Value>,
    ) => WorkbenchPageRegistryStoreState<Value>["layoutActivation"],
    normalize?: (state: WorkbenchPageRegistryStoreState<Value>) => WorkbenchPageRegistryStoreState<Value>,
  ): Disposable;
  activateLocation(input: WorkbenchPageLocationCommitInput): void;
  refreshModePlacements(destination?: PlacementDestination): void;
  refreshShellPlacements(destination?: PlacementDestination): void;
  clearProject(projectId: string | undefined): void;
}

const registryInternals = new WeakMap<object, WorkbenchPageRegistryInternals<unknown>>();

export const setWorkbenchPageRegistryInternals = <Value>(
  registry: WorkbenchPageRegistry<Value>,
  internals: WorkbenchPageRegistryInternals<Value>,
) => {
  registryInternals.set(registry, internals as WorkbenchPageRegistryInternals<unknown>);
};

export const getWorkbenchPageRegistryInternals = <Value>(registry: WorkbenchPageRegistry<Value>) => {
  const internals = registryInternals.get(registry) as WorkbenchPageRegistryInternals<Value> | undefined;
  if (!internals) throw new Error("Workbench page registry internals are unavailable");
  return internals;
};
