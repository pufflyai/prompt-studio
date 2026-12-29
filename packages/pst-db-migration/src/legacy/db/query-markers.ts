export const identityQueryKey = "@pstdio/identity-query-v1";
// Revisit missing metadata left by ordered identities allocated after the v1 backfill.
export const identityQueryVersion = "v2";
export const identityQueryMarker = `@pstdio/query-format/${JSON.stringify(["@core-identities", identityQueryVersion, "0"])}`;
