import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { usesShortManifest } from "pst-api-contracts/extension-host";
import { ID_SEGMENT_PATTERN } from "../contract-identity";
import type { ExtensionDiagnostic } from "../types/runtime";
import { type ExtensionApiOptions, getExtensionApiVersionError } from "./extension-api-admission";

export {
  type ExtensionApiOptions,
  type ExtensionApiProvider,
  getExtensionApiVersionError,
} from "./extension-api-admission";

import { createDiagnostic } from "./diagnostics";
import { readExtensionPack } from "./extension-pack";
import { manifestFields } from "./manifest-fields";
import { parseProcessEnvironmentDeclaration } from "./process-environment-declaration";

const SEMVER_PATTERN = /^\d+\.\d+\.\d+(?:[-+][0-9A-Za-z.-]+)?$/;

export const isRuntimeCliName = (value: unknown): value is string =>
  typeof value === "string" && /^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(value);

export type ExtensionLoadScope = "user" | "repo";

export interface PackageManifest {
  name: string;
  version: string;
  displayName?: string;
  description?: string;
  icon?: string;
  publisher: string;
  main: string;
  enginesPstdio: string;
  extensionPack?: string[];
  pstdio?: {
    scope?: ExtensionLoadScope;
    /** A CLI the host checks before provisioning a prebuilt harness's dependencies. */
    runtimeCli?: string;
    desktopNotifications?: boolean;
    projectFiles?: { tracked: boolean };
    /** Host variable names the extension may ask the host to pass to the children it starts. */
    processEnvironment?: string[];
  };
  id: string;
}

export type ReadPackageManifestResult = {
  manifest: PackageManifest | null;
  entryPath: string | null;
  diagnostics: ExtensionDiagnostic[];
};

const isStringRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const optionalString = (value: unknown) => (typeof value === "string" && value.length > 0 ? value : undefined);

const requireField = (
  diagnostics: ExtensionDiagnostic[],
  packagePath: string,
  field: string,
  value: unknown,
): value is string => {
  if (typeof value === "string" && value.length > 0) return true;
  diagnostics.push(
    createDiagnostic({
      code: "extension_manifest_missing_field",
      message: `package.json is missing required field "${field}"`,
      sourcePath: packagePath,
    }),
  );
  return false;
};

const validateSegment = (diagnostics: ExtensionDiagnostic[], packagePath: string, field: string, value: string) => {
  if (ID_SEGMENT_PATTERN.test(value)) return true;
  diagnostics.push(
    createDiagnostic({
      code: "extension_manifest_invalid_value",
      message: `${field} "${value}" does not match ${ID_SEGMENT_PATTERN}`,
      sourcePath: packagePath,
    }),
  );
  return false;
};

const validateSemver = (diagnostics: ExtensionDiagnostic[], packagePath: string, field: string, value: string) => {
  if (SEMVER_PATTERN.test(value)) return true;
  diagnostics.push(
    createDiagnostic({
      code: "extension_manifest_invalid_value",
      message: `${field} "${value}" is not a valid semver`,
      sourcePath: packagePath,
    }),
  );
  return false;
};

export const validateMetadata = (
  diagnostics: ExtensionDiagnostic[],
  packagePath: string,
  value: unknown,
  key: string,
  legacy: boolean,
): PackageManifest["pstdio"] | null => {
  if (value === undefined) return undefined;
  if (!isStringRecord(value)) {
    diagnostics.push(
      createDiagnostic({
        code: "extension_manifest_invalid_value",
        message: `${key} must be an object`,
        sourcePath: packagePath,
      }),
    );
    return null;
  }

  const scope = value.scope;
  if (scope !== undefined && scope !== "user" && scope !== "repo") {
    diagnostics.push(
      createDiagnostic({
        code: "extension_manifest_invalid_value",
        message: `${key}.scope "${String(scope)}" must be "user" or "repo"`,
        sourcePath: packagePath,
      }),
    );
    return null;
  }

  const runtimeCli = value.runtimeCli;
  if (runtimeCli !== undefined && !isRuntimeCliName(runtimeCli)) {
    diagnostics.push(
      createDiagnostic({
        code: "extension_manifest_invalid_value",
        message: `${key}.runtimeCli must be an executable name without a path or arguments`,
        sourcePath: packagePath,
      }),
    );
    return null;
  }

  const desktopNotifications = value.desktopNotifications;
  if (desktopNotifications !== undefined && typeof desktopNotifications !== "boolean") {
    diagnostics.push(
      createDiagnostic({
        code: "extension_manifest_invalid_value",
        message: `${key}.desktopNotifications must be a boolean`,
        sourcePath: packagePath,
      }),
    );
    return null;
  }

  const projectFiles = value.projectFiles;
  if (projectFiles !== undefined && (!isStringRecord(projectFiles) || typeof projectFiles.tracked !== "boolean")) {
    diagnostics.push(
      createDiagnostic({
        code: "extension_manifest_invalid_value",
        message: `${key}.projectFiles.tracked must be a boolean`,
        sourcePath: packagePath,
      }),
    );
    return null;
  }

  // Every backend runs in its worker. `backendRuntime` chose that before it became the only
  // runtime, so packages that still carry it load unchanged.
  const processEnvironment =
    value.processEnvironment === undefined
      ? undefined
      : parseProcessEnvironmentDeclaration(value.processEnvironment, { legacy });
  if (processEnvironment?.error) {
    diagnostics.push(
      createDiagnostic({
        code: "extension_manifest_invalid_value",
        message: processEnvironment.error.replace(/^pstdio\./, `${key}.`),
        sourcePath: packagePath,
      }),
    );
    return null;
  }

  if (
    scope === undefined &&
    runtimeCli === undefined &&
    projectFiles === undefined &&
    desktopNotifications === undefined &&
    !processEnvironment
  )
    return undefined;
  return {
    ...(desktopNotifications !== undefined ? { desktopNotifications } : {}),
    ...(scope ? { scope } : {}),
    ...(runtimeCli ? { runtimeCli } : {}),
    ...(processEnvironment ? { processEnvironment: processEnvironment.names } : {}),
    ...(projectFiles ? { projectFiles: { tracked: projectFiles.tracked as boolean } } : {}),
  };
};

export const readPackageManifestMetadata = (
  packageDir: string,
  tree?: { json: string; hasFile: (path: string) => boolean },
): ReadPackageManifestResult => {
  const diagnostics: ExtensionDiagnostic[] = [];
  const packagePath = join(packageDir, "package.json");

  if (!tree && !existsSync(packagePath)) {
    diagnostics.push(
      createDiagnostic({
        code: "extension_manifest_not_found",
        message: `package.json is missing in ${packageDir}`,
        sourcePath: packageDir,
      }),
    );
    return { manifest: null, entryPath: null, diagnostics };
  }

  let raw: unknown;
  try {
    raw = JSON.parse(tree?.json ?? readFileSync(packagePath, "utf8"));
  } catch (error) {
    diagnostics.push(
      createDiagnostic({
        code: "extension_manifest_invalid_json",
        message: `package.json could not be parsed: ${error instanceof Error ? error.message : String(error)}`,
        sourcePath: packagePath,
      }),
    );
    return { manifest: null, entryPath: null, diagnostics };
  }

  if (!isStringRecord(raw)) {
    diagnostics.push(
      createDiagnostic({
        code: "extension_manifest_invalid_value",
        message: "package.json must be a JSON object",
        sourcePath: packagePath,
      }),
    );
    return { manifest: null, entryPath: null, diagnostics };
  }

  const name = raw.name;
  const version = raw.version;
  const publisher = raw.publisher;
  const main = raw.main;
  const { engine: enginesPstdio, metadata, key, error } = manifestFields(raw);
  if (error) {
    diagnostics.push(
      createDiagnostic({
        code: "extension_manifest_invalid_value",
        message: error,
        sourcePath: packagePath,
      }),
    );
    return { manifest: null, entryPath: null, diagnostics };
  }
  const pstdio = validateMetadata(diagnostics, packagePath, metadata, key, !usesShortManifest(raw));

  const hasName = requireField(diagnostics, packagePath, "name", name);
  const hasVersion = requireField(diagnostics, packagePath, "version", version);
  const hasPublisher = requireField(diagnostics, packagePath, "publisher", publisher);
  const hasMain = requireField(diagnostics, packagePath, "main", main);
  const hasEnginesPstdio = requireField(diagnostics, packagePath, "engines.pstdio", enginesPstdio);

  const ok =
    hasName &&
    validateSegment(diagnostics, packagePath, "name", name) &&
    hasVersion &&
    validateSemver(diagnostics, packagePath, "version", version) &&
    hasPublisher &&
    validateSegment(diagnostics, packagePath, "publisher", publisher) &&
    hasMain &&
    hasEnginesPstdio &&
    pstdio !== null;

  if (!ok) return { manifest: null, entryPath: null, diagnostics };

  let extensionPack: string[] | undefined;
  try {
    extensionPack = readExtensionPack(raw.extensionPack, `${publisher}.${name}`);
  } catch (error) {
    diagnostics.push(
      createDiagnostic({
        code: "extension_manifest_invalid_value",
        message: (error as Error).message,
        sourcePath: packagePath,
      }),
    );
    return { manifest: null, entryPath: null, diagnostics };
  }

  let icon = optionalString(raw.icon);
  try {
    if (!tree) readExtensionIcon(packageDir, icon);
  } catch (error) {
    diagnostics.push(
      createDiagnostic({
        code: "extension_manifest_invalid_value",
        severity: "warning",
        message: `icon is unavailable: ${error instanceof Error ? error.message : String(error)}`,
        sourcePath: packagePath,
      }),
    );
    icon = undefined;
  }

  const entryPath = resolveEntry(diagnostics, packagePath, packageDir, main as string, tree?.hasFile);
  if (!entryPath) return { manifest: null, entryPath: null, diagnostics };

  const manifest: PackageManifest = {
    name: name as string,
    version: version as string,
    displayName: optionalString(raw.displayName),
    description: optionalString(raw.description),
    icon,
    publisher: publisher as string,
    main: main as string,
    enginesPstdio: enginesPstdio as string,
    ...(extensionPack ? { extensionPack } : {}),
    ...(pstdio ? { pstdio } : {}),
    id: `${publisher as string}.${name as string}`,
  };

  return { manifest, entryPath, diagnostics };
};

export const readPackageManifest = (
  packageDir: string,
  options: ExtensionApiOptions = {},
): ReadPackageManifestResult => {
  const result = readPackageManifestMetadata(packageDir);
  if (!result.manifest) return result;

  const versionError = getExtensionApiVersionError(result.manifest.name, result.manifest.enginesPstdio, options);
  if (!versionError) return result;

  return {
    manifest: null,
    entryPath: null,
    diagnostics: [
      ...result.diagnostics,
      createDiagnostic({
        code: "extension_manifest_unsupported_api_version",
        message: versionError,
        sourcePath: join(packageDir, "package.json"),
      }),
    ],
  };
};

import { readExtensionIcon } from "./extension-icon";
import { resolveEntry } from "./package-entry";

/** Preserve observable identity without inspecting code the host cannot run. */
export const unavailableManifestLoadKey = (packagePath: string, options: ExtensionApiOptions = {}) => {
  const { manifest, entryPath, diagnostics } = readPackageManifestMetadata(packagePath);
  if (manifest && entryPath && !getExtensionApiVersionError(manifest.name, manifest.enginesPstdio, options)) return;
  return `manifest-${createHash("sha256").update(JSON.stringify({ manifest, diagnostics })).digest("hex")}`;
};
