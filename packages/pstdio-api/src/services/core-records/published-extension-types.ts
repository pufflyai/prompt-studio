import type { AssetReference } from "pstdio-api-contracts";
import type { JsonObject } from "pstdio-api-contracts/extension-kernel";
import type { TeamExtensionPolicy } from "pstdio-sync-contracts";
import type { Publication } from "../../features/extensions/publication/types";
import type { RecordsService } from "../records/types";

export type PublishedSelector = Pick<Publication, "revision" | "enabled" | "teamPolicyRevision">;
export interface PublishedExtensionChoice {
  extensionId: string;
  /** Scope-bound revision of the mutable selector, distinct from the package content hash. */
  revision: string;
  /** Policy admission survives a malformed or removed selector so explicit removals remain effective. */
  teamPolicyRevision?: string;
  selector: PublishedSelector | null;
  publication: Publication | null;
  asset: AssetReference | null;
  exists: boolean;
  removed: boolean;
  damaged: boolean;
}
export interface PublishedExtensionInput {
  records: RecordsService;
  projectId: string;
  serial<T>(key: string, run: () => Promise<T>): Promise<T>;
  authorizeWrite(): Promise<void>;
  readPolicy(): Promise<TeamExtensionPolicy[]>;
  signal?: AbortSignal;
}
export interface PublishedReplacement {
  extensionId: string;
  expectedRevision: string;
  beforeCommit?: () => Promise<void>;
}
export interface PublishedSelectionOptions {
  expectedRevision?: string;
  replacement?: PublishedReplacement;
}
/** Host-only undo data lives with its in-flight activation; it is never a second persisted catalog. */
export interface PublishedExtensionUndo {
  projectId: string;
  extensionId: string;
  removedRevision: string;
  previous: JsonObject;
}
