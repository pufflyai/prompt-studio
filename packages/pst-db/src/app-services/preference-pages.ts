import type { CorePreferenceKey, CorePreferences } from "./core-preferences";

export const preferenceRows = async (
  core: CorePreferences,
  namespace: Omit<CorePreferenceKey, "key">,
  prefix: string,
) => {
  const rows = [];
  let after: string | undefined;
  do {
    const page = await core.query({ ...namespace, keyPrefix: prefix, limit: 200, after });
    rows.push(...page.rows);
    if (page.next && page.next === after) throw new Error("Preference page did not advance");
    after = page.next ?? undefined;
  } while (after);
  return rows;
};
