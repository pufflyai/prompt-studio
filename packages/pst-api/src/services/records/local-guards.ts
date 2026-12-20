import type { RecordCommit } from "pst-api-contracts/extension-kernel";
import { localObservation, observedBase, recordId } from "./identity";
import type { SpaceHandle } from "./service";

export const localGuardConflicts = (
  space: SpaceHandle,
  owner: string,
  key: string,
  guards: RecordCommit["localGuards"],
) =>
  space.local.guardConflicts(guards, {
    owner,
    qualify: (id) => recordId(owner, id),
    read: (id) => space.store.liveRevision(id),
    observe: (token) => ({ base: observedBase(token, key, space.store.meta())!, local: localObservation(token) }),
  });
