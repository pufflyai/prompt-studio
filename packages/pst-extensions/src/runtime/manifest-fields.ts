import { isDeepStrictEqual } from "node:util";
import { usesShortManifest } from "pst-api-contracts/extension-host";
import { parseExtensionApiDeclaration } from "pst-api-contracts/extension-kernel";

// An existing engines.pstdio declaration always selects the original contract.
// Older extensions could already have unrelated fields named pst.
export const manifestFields = (raw: Record<string, unknown>, purpose: "local" | "publish" = "local") => {
  const engines = (raw.engines ?? {}) as Record<string, unknown>;
  if (!usesShortManifest(raw))
    return { engine: engines?.pstdio, metadata: raw.pstdio, key: "pstdio" as const, error: undefined };

  const conflict = raw.pstdio !== undefined && raw.pst !== undefined && !isDeepStrictEqual(raw.pst, raw.pstdio);
  // Prompt Studio 0.53.0 selects by API range before downloading a manifest it cannot parse.
  const minimum = purpose === "publish" ? "0.6.8" : "0.6.7";
  const terms = typeof engines.pst === "string" ? parseExtensionApiDeclaration(engines.pst) : null;
  const supported = terms?.every((version) => Bun.semver.order(version, minimum) >= 0);
  const key = raw.pst === undefined && raw.pstdio !== undefined ? "pstdio" : "pst";
  let error: string | undefined;
  if (conflict) error = "Conflicting pst and pstdio extension metadata.";
  else if (!supported)
    error = `Every engines.pst range must start at ^${minimum} or later. Use engines.pstdio for earlier hosts.`;
  return { engine: engines.pst, metadata: raw[key], key, error };
};
