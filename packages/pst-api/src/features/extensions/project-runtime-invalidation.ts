import type { RuntimeInvalidationInput } from "./project-extension-runtime-snapshot";
import { canonicalSourcePath, type createExtensionSourceCache } from "./project-extension-runtime-sources";
import { invalidateProjectRuntime, markDirty, type ProjectState } from "./project-runtime-state";

export const invalidateRuntimeSources = (
  states: Map<string, ProjectState>,
  sources: ReturnType<typeof createExtensionSourceCache>,
  input: RuntimeInvalidationInput,
  options?: { flushPendingReload?: boolean },
) => {
  if (input.sourcePath) {
    const sourcePath = canonicalSourcePath(input.sourcePath);
    if (input.reason === "source_reloaded") sources.reload(sourcePath);
    else sources.recheck(sourcePath);
    let affected = 0;
    for (const [projectId, state] of states) {
      if (projectId !== input.projectId && !state.knownSourcePaths.has(sourcePath)) continue;
      markDirty(state, input.reason);
      affected += 1;
    }
    return affected;
  }
  if (input.projectId) {
    return invalidateProjectRuntime(states, input.projectId, input.reason, options);
  }
  sources.recheckAll();
  for (const state of states.values()) markDirty(state, input.reason);
  return states.size;
};
