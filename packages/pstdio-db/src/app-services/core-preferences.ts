import type { JsonValue } from "pstdio-api-contracts/extension-kernel";
export type CorePreferenceSync = "device" | "team" | "personal";
export interface CorePreferenceKey {
  scope: string;
  scopeId: string;
  extensionId: string;
  key: string;
  projectId?: string;
}
export interface CorePreferenceRow {
  scope: string;
  scopeId: string;
  extensionId: string;
  key: string;
  value: JsonValue;
  sync: CorePreferenceSync;
  projectId: string | null;
  updatedAt: string;
}
export interface CorePreferences {
  get(key: CorePreferenceKey): Promise<CorePreferenceRow | null>;
  set(input: CorePreferenceKey & { value: JsonValue; sync: CorePreferenceSync }): Promise<CorePreferenceRow>;
  remove(key: CorePreferenceKey): Promise<CorePreferenceRow | null>;
  query(
    input: Omit<CorePreferenceKey, "key"> & {
      sync?: CorePreferenceSync;
      limit: number;
      after?: string;
      keyPrefix?: string;
    },
  ): Promise<{ rows: CorePreferenceRow[]; next: string | null }>;
}

/** Host-only read-modify-write admission; records files remain separate transactions. */
export interface CorePreferenceAdmission extends CorePreferences {
  withOwnerAdmission<T>(extensionId: string, run: () => Promise<T>): Promise<T>;
  usage(input: { extensionId: string; keyPrefix?: string }): Promise<{ bytes: number; entries: number }>;
  queryProject(input: {
    projectId: string;
    extensionId?: string;
    sync?: CorePreferenceSync;
    keyPrefix?: string;
    limit: number;
    after?: string;
  }): Promise<{ rows: CorePreferenceRow[]; next: string | null }>;
}
