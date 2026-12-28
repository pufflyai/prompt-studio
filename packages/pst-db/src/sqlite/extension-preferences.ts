import type { Database } from "bun:sqlite";
import { parseProjectExtensionId, projectExtensionId } from "../services/extension-instances/project-extension-row";
import {
  automationPreference,
  type createExtensionAutomationPreferencesDBService,
} from "../services/extension-preferences/automation-preferences";
import {
  type createExtensionSkillPreferencesDBService,
  skillPreference,
} from "../services/extension-preferences/extension-preferences";
import {
  type createExtensionSettingsDBService,
  type ExtensionSettingKey,
  extensionSetting,
} from "../services/extension-settings/extension-settings";
import {
  extensionSettingPreferenceOwner,
  type WebviewPreferenceKey,
  webviewPreferenceKey,
} from "../services/preferences/preference-owners";
import type { createWebviewPreferencesDBService } from "../services/webview-preferences/webview-preferences";
import { decode, type Row, type sqlitePreferences } from "./preferences";

type Access = ReturnType<typeof sqlitePreferences>["access"];
const select = `SELECT scope,scope_id,extension_id,project_id,key,sync,value,updated_at
  FROM preference_owners JOIN preferences ON owner=id`;
const now = () => new Date().toISOString();
function instanceOwner(project: string, id: string) {
  const parsed = parseProjectExtensionId(id);
  if (!parsed || parsed.projectId !== project || projectExtensionId(project, parsed.extensionRef) !== id) return null;
  return { scope: "project" as const, scope_id: id, extension_id: parsed.extensionRef, project_id: project };
}

function choices(db: Database, access: Access) {
  const rows = db.query<Row, [string, string | null, string | null, string]>(`${select}
  WHERE scope='project' AND project_id=? AND (? IS NULL OR scope_id=?) AND instr(key,?)=1 ORDER BY key`);
  const list = (project: string, id: string | undefined, prefix: string) =>
    rows.all(project, id ?? null, id ?? null, prefix).map(decode);
  function get(project: string, id: string, key: string) {
    const owner = instanceOwner(project, id);
    return owner ? access.lookup({ ...owner, key }) : null;
  }
  function remove(project: string, id: string, key: string) {
    const owner = instanceOwner(project, id);
    return !!owner && access.remove({ ...owner, key });
  }
  const update = db.transaction((project: string, id: string, key: string, defaults: object, patch: object) => {
    const owner = instanceOwner(project, id);
    if (!owner) throw Error("Extension instance not found in project");
    const previous = access.lookup({ ...owner, key });
    const original = previous ? (previous.value as object) : { ...defaults, created_at: now() };
    const fields = Object.fromEntries(Object.entries(patch).filter(([, v]) => v !== undefined));
    return access.write({ ...owner, key, sync: "team", value: { ...original, ...fields } });
  });
  const extensionSkillPreferencesDBService = {
    async list(project, id?: string) {
      return list(project, id, "skill:").map(skillPreference);
    },
    async get(project, id, key) {
      const row = get(project, id, `skill:${key}`);
      return row ? skillPreference(row) : null;
    },
    async remove(project, id, key) {
      return remove(project, id, `skill:${key}`);
    },
    async set(input) {
      const {
        project_id,
        extension_instance_id,
        skill_key,
        enabled,
        display_name_override,
        description_override,
        metadata_json,
      } = input;
      return skillPreference(
        update.immediate(
          project_id,
          extension_instance_id,
          `skill:${skill_key}`,
          { enabled: true, display_name_override: null, description_override: null, metadata_json: {} },
          { enabled, display_name_override, description_override, metadata_json },
        ),
      );
    },
  } satisfies ReturnType<typeof createExtensionSkillPreferencesDBService>;
  const extensionAutomationPreferencesDBService = {
    async list(project, id?: string) {
      return list(project, id, "automation:").map(automationPreference);
    },
    async get(project, id, key) {
      const row = get(project, id, `automation:${key}`);
      return row ? automationPreference(row) : null;
    },
    async remove(project, id, key) {
      return remove(project, id, `automation:${key}`);
    },
    async set(input) {
      return automationPreference(
        update.immediate(
          input.project_id,
          input.extension_instance_id,
          `automation:${input.automation_id}`,
          {},
          { enabled: input.enabled },
        ),
      );
    },
  } satisfies ReturnType<typeof createExtensionAutomationPreferencesDBService>;
  return { extensionSkillPreferencesDBService, extensionAutomationPreferencesDBService };
}

function settings(db: Database, access: Access) {
  const address = (input: ExtensionSettingKey) => ({
    ...extensionSettingPreferenceOwner(input),
    key: `setting:${input.key}`,
  });
  const rows = db.query<Row, [string, string, string]>(
    `${select} WHERE scope=? AND scope_id=? AND extension_id=? AND instr(key,'setting:')=1 ORDER BY key`,
  );
  const set = db.transaction((input: ExtensionSettingKey & { value_json: unknown }) => {
    const key = address(input);
    if (input.owner_type === "extension_instance" && !parseProjectExtensionId(input.owner_id))
      throw Error("Extension instance not found in project");
    const existing = access.lookup(key);
    const stamp = now();
    const created_at = existing ? extensionSetting(existing, input).created_at : stamp;
    const sync = ({ extension_instance: "team", device_extension: "device", installed_extension: "personal" } as const)[
      input.owner_type
    ];
    const row = access.write({ ...key, value: { value: input.value_json, created_at }, updated_at: stamp, sync });
    return extensionSetting(row, input);
  });
  return {
    async getValue(input) {
      const row = access.lookup(address(input));
      return row ? extensionSetting(row, input) : null;
    },
    async listValues(input) {
      const key = extensionSettingPreferenceOwner(input);
      return rows.all(key.scope, key.scope_id, key.extension_id).map((row) => extensionSetting(decode(row), input));
    },
    async setValue(input) {
      return set.immediate(input);
    },
    async deleteValue(input) {
      return access.remove(address(input));
    },
  } satisfies ReturnType<typeof createExtensionSettingsDBService>;
}

function webviews(db: Database, access: Access) {
  // Count stored UTF-8 bytes within the writer transaction. The current key
  // is replaced, and every scope of this extension shares the same budget.
  const usage = db.query<
    { bytes: number },
    [string, string, string, string]
  >(`SELECT coalesce(sum(length(CAST(value AS BLOB))),0) AS bytes
  FROM preference_owners JOIN preferences ON owner=id
  WHERE extension_id=? AND instr(key,'webview:')=1 AND NOT (scope=? AND scope_id=? AND key=?)`);
  const address = (input: WebviewPreferenceKey) => {
    const key = webviewPreferenceKey(input);
    if (key.scope !== "user" && key.scope !== "project" && key.scope !== "device") throw Error("Unsupported scope");
    return { ...key, scope: key.scope };
  };
  const set = db.transaction((input: WebviewPreferenceKey, json: string, size: number) => {
    const key = address(input);
    if (usage.get(key.extension_id, key.scope, key.scope_id, key.key)!.bytes + size > 262144)
      throw Error("preference_too_large: extension exceeds 256 KiB");
    access.write({
      ...key,
      value: JSON.parse(json),
      sync: ({ user: "personal", project: "team", device: "device" } as const)[key.scope],
    });
  });
  return {
    async get(input) {
      return access.lookup(address(input))?.value;
    },
    async set(input) {
      const json = JSON.stringify(input.value_json);
      const bytes = Buffer.byteLength(json);
      if (bytes > 16384) throw Error("preference_too_large: value exceeds 16 KiB");
      set.immediate(input, json, bytes);
    },
  } satisfies ReturnType<typeof createWebviewPreferencesDBService>;
}

export function sqliteExtensionPreferences(db: Database, access: Access) {
  return {
    ...choices(db, access),
    extensionSettingsDBService: settings(db, access),
    webviewPreferencesDBService: webviews(db, access),
  };
}
