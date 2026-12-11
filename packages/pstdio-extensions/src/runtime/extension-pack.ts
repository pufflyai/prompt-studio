/** Packs use the same immutable packages and publisher identities as other extensions. */
export const readExtensionPack = (value: unknown, owner: string): string[] | undefined => {
  if (value === undefined) return;
  if (
    !Array.isArray(value) ||
    value.length < 1 ||
    value.length > 100 ||
    value.some((id) => typeof id !== "string" || !/^[a-z][a-z0-9-]*\.[a-z][a-z0-9-]*$/.test(id) || id === owner) ||
    new Set(value).size !== value.length
  )
    throw new Error("extensionPack must contain 1–100 unique full extension IDs and cannot include itself");
  return value;
};
