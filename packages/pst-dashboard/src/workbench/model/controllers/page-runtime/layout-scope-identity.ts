/** The project that owns a saved layout, so a project's layouts can be listed and transformed together. */
export const layoutScopeProjectId = (scope: string | undefined) => {
  if (!scope) return;
  const legacy = scope.match(/^project\/([^/]+)/);
  if (legacy) return legacy[1];
  const prefix = ["workbench-main:", "workbench-collection-main:", "workbench-mode:"].find((value) =>
    scope.startsWith(value),
  );
  if (!prefix) return;
  try {
    const tuple: unknown = JSON.parse(scope.slice(prefix.length));
    return Array.isArray(tuple) && typeof tuple[0] === "string" ? tuple[0] : undefined;
  } catch {
    return;
  }
};
