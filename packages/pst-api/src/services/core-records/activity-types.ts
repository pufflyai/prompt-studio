import type { ResourceActivityEntry } from "pst-api-contracts";
import type { JsonObject, ResourceRef } from "pst-api-contracts/extension-kernel";
import type { RecordsService } from "../records/types";

export interface ActivityInput {
  records: RecordsService;
  projectId: string;
  serial<T>(key: string, run: () => Promise<T>): Promise<T>;
  /** Semantic resource kinds are resolved by their owner rather than treated as storage kinds. */
  resourceReference?(resource: ResourceRef): Promise<{ target: string; details: JsonObject } | undefined>;
}
export interface ActivityPreserved {
  createdAt?: string;
  source?: ResourceRef;
  handoffDeviceId?: string;
}
export interface ActivityAttachmentInput {
  key?: string;
  name: string;
  mimeType: string;
  data: Uint8Array;
}
export type ActivityChange = (entry: ResourceActivityEntry) => ResourceActivityEntry;
