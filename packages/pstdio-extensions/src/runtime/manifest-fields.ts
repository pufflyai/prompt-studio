import { isDeepStrictEqual } from "node:util";

// An existing engines.pstdio declaration always selects the original contract.
// Older extensions could already have unrelated fields named pst.
export const manifestFields = (raw: Record<string, unknown>) => {
  const engines = raw.engines as Record<string, unknown> | undefined;
  if (engines?.pstdio !== undefined || engines?.pst === undefined)
    return { engine: engines?.pstdio, metadata: raw.pstdio, conflict: false };

  const conflict = raw.pstdio !== undefined && raw.pst !== undefined && !isDeepStrictEqual(raw.pst, raw.pstdio);
  return { engine: engines.pst, metadata: raw.pst === undefined ? raw.pstdio : raw.pst, conflict };
};
