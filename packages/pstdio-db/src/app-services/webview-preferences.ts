import { eq } from "drizzle-orm";
import { canonicalExtensionId } from "pstdio-api-contracts/extension-host";
import type { JsonValue } from "pstdio-api-contracts/extension-kernel";
import type { SqliteDbClient } from "../db/connection.sqlite";
import { projects } from "../db/schemas.sqlite";
import type { CorePreferenceAdmission, CorePreferenceSync } from "./core-preferences";
import { createSqlitePreferencesAppService } from "./preferences";

interface WebviewPreferenceKey {
  extension_id: string;
  name: string;
  scope_type: string;
  scope_id: string;
}
const byteLength = (value: unknown) => {
  const encoded = JSON.stringify(value);
  if (typeof encoded !== "string") throw new Error("Preference must contain a JSON value");
  return Buffer.byteLength(encoded);
};
export const createSqliteWebviewPreferencesAppService = (db: SqliteDbClient, core: CorePreferenceAdmission) => {
  const preferences = createSqlitePreferencesAppService(db, core);
  const address = async (input: WebviewPreferenceKey) => {
    const extension_id = canonicalExtensionId(input.extension_id);
    let project_id: string | undefined;
    if (input.scope_type === "project" || input.scope_type === "device") {
      const project = db.select({ id: projects.id }).from(projects).where(eq(projects.id, input.scope_id)).get();
      if (!project) return null;
      project_id = project.id;
    }
    const key = {
      scope: input.scope_type,
      scope_id: input.scope_id,
      extension_id,
      key: `webview:${input.name}`,
      ...(project_id && { project_id }),
    };
    const owner = await preferences.resolveOwner(key);
    return owner ? { ...owner, key: key.key } : null;
  };
  return {
    async get(input: WebviewPreferenceKey) {
      const key = await address(input);
      return key ? (await core.get(key))?.value : undefined;
    },
    async set(input: WebviewPreferenceKey & { value_json: unknown }) {
      const bytes = byteLength(input.value_json);
      if (bytes > 16384) throw new Error("preference_too_large: value exceeds 16 KiB");
      const key = await address(input);
      if (!key) throw new Error("Preference scope not found");
      await core.withOwnerAdmission(key.extensionId, async () => {
        const previous = await core.get(key);
        const usage = await core.usage({ extensionId: key.extensionId, keyPrefix: "webview:" });
        if (usage.bytes - (previous ? byteLength(previous.value) : 0) + bytes > 262144)
          throw new Error("preference_too_large: extension exceeds 256 KiB");
        let sync: CorePreferenceSync = "device";
        if (key.scope === "project") sync = "team";
        if (key.scope === "user") sync = "personal";
        await core.set({ ...key, sync, value: input.value_json as JsonValue });
      });
    },
  };
};
