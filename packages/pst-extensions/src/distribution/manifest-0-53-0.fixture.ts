import { supportsExtensionApiVersion } from "pst-api-contracts/extension-kernel";
import { resolveEntry } from "../runtime/package-entry";

// Required-field path of readPackageManifestMetadata from pstdio@0.53.0
// (18acf04c06fe0303b90526b3ef91992e347dec1c, packages/pstdio-extensions/src/runtime/package-manifest.ts).
// These in-memory packages have no optional host metadata. Keep the parser independent
// of today's manifest field selection so it cannot learn the short syntax.
const ID_SEGMENT_PATTERN = /^[a-z][a-z0-9-]*$/;
const SEMVER_PATTERN = /^\d+\.\d+\.\d+(?:[-+][0-9A-Za-z.-]+)?$/;
const isStringRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);
const requireField = (value: unknown): value is string => typeof value === "string" && value.length > 0;

export const readManifest0530 = async (files: Map<string, File>) => {
  const raw: unknown = await files.get("package.json")?.json();
  if (!isStringRecord(raw)) return null;
  const name = raw.name;
  const version = raw.version;
  const publisher = raw.publisher;
  const main = raw.main;
  const engines = isStringRecord(raw.engines) ? raw.engines : undefined;
  const enginesPstdio = engines?.pstdio;
  if (
    !requireField(name) ||
    !ID_SEGMENT_PATTERN.test(name) ||
    !requireField(version) ||
    !SEMVER_PATTERN.test(version) ||
    !requireField(publisher) ||
    !ID_SEGMENT_PATTERN.test(publisher) ||
    !requireField(main) ||
    !requireField(enginesPstdio) ||
    !resolveEntry([], "package.json", ".", main, (path) => files.has(path)) ||
    !supportsExtensionApiVersion(enginesPstdio, "0.6.7")
  )
    return null;
  return { id: `${publisher}.${name}`, version, enginesPstdio };
};
