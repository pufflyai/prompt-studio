export const owner = { scope: "global", scope_id: "global", extension_id: "" } as const;
export const defaults = {
  teams_enabled: false,
  managed_extensions_enabled: false,
  sessions_widget_enabled: false,
};
export type Settings = typeof defaults;

export function settingsValues(rows: { key: string; value: unknown; updated_at: string }[]) {
  const values = new Map(rows.map((row) => [row.key, row.value]));
  if (!values.has("settings_created_at")) return null;
  const created_at = values.get("settings_created_at") as string;
  const timestamps = rows.filter((row) => row.key in defaults).map((row) => row.updated_at);
  return {
    id: "global",
    created_at,
    updated_at: timestamps.sort().at(-1) ?? created_at,
    teams_enabled: values.get("teams_enabled") === true,
    managed_extensions_enabled: values.get("managed_extensions_enabled") === true,
    sessions_widget_enabled: values.get("sessions_widget_enabled") === true,
  };
}
