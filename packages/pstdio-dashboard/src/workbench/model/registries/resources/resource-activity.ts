import type { ResourceActivityApi, ResourceActivityCapabilities, ResourceRef } from "@pstdio/sdk/extensions";
import type { ActivityTyping, ActivityTypingEvent } from "pstdio-api-contracts";
export interface ActivityTarget {
  harnessId: string;
  modelId: string;
  label: string;
}
export interface ResourceActivityBinding {
  capabilities: ResourceActivityCapabilities;
  api: ResourceActivityApi;
  typing?(resource: ResourceRef, signal: ActivityTyping): Promise<void>;
  watch(
    resource: ResourceRef,
    input: { signal: AbortSignal; onChange(): void; onTyping?(event: ActivityTypingEvent): void; onReady?(): void },
  ): Promise<void>;
  targets?(): Promise<ActivityTarget[]>;
}
