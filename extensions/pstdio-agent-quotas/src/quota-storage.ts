import { projectCollectionItemId } from "@pstdio/sdk/data";
import type { CommandContext } from "@pstdio/sdk/extensions";
import type { ProviderQuotas } from "./shared";

export const quotaKinds = {
  quota: { upgrade: { prefix: "quota:" } },
  quotas: {},
  settings: {},
  migrations: {},
} as const;

export interface EnabledRecord {
  ids: string[];
  checkedAt: string;
  icons?: Record<string, string>;
}

// Only the cached check carries retry timing. The views receive the last successful observation.
export type QuotaCheck = ProviderQuotas & { lastReading?: ProviderQuotas };
type Cache = { quotas: QuotaCheck; settings: EnabledRecord | { provider: string }; migrations: boolean };
type Context = Pick<CommandContext, "projectId" | "storage">;

// The importer preserves collection addresses and the value envelope of their entries.
export const readCache = async <K extends keyof Cache>(ctx: Context, kind: K, key: string) => {
  const record = await ctx.storage.records.get(projectCollectionItemId(ctx.projectId, kind, key));
  return record?.value.value as Cache[K] | undefined;
};

export const writeCache = async <K extends keyof Cache>(ctx: Context, kind: K, key: string, value: Cache[K]) => {
  const records = ctx.storage.records;
  const result = await records.commit({
    operationId: records.ids.create(),
    edits: [
      {
        kind,
        id: projectCollectionItemId(ctx.projectId, kind, key),
        replace: { value: JSON.parse(JSON.stringify(value)) },
      },
    ],
  });
  if (result.state === "refused") throw new Error("Could not save agent quota settings.");
};
