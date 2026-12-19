import type { DeclaredExtensionConnection, HarnessProvider, WorkspaceTypeProvider } from "@pstdio/sdk/extensions";
import { readExtensionConnectionOrigin } from "pstdio-api-contracts/extension-host";
import type {
  NormalizedExtension,
  RuntimeConnectionRecord,
  RuntimeHarnessRecord,
  RuntimeWorkspaceTypeRecord,
} from "../../types/runtime";
import { createDiagnostic } from "../diagnostics";
import type { LoadedExtensionSource } from "../loader";
import { type Accumulator, isRecord } from "./accumulator";
import { contributionArray, contributionRecordBase, uniqueContributions } from "./contribution-collection";
import { isLocalizableString } from "./localizable";

const isValidSelectDescriptor = (descriptor: Record<string, unknown>) => {
  if (!Array.isArray(descriptor.options)) return false;
  if (descriptor.options.length === 0) return false;

  const values = new Set<string>();
  for (const option of descriptor.options) {
    if (!isRecord(option) || typeof option.label !== "string" || typeof option.value !== "string") return false;
    if (option.localizedLabel !== undefined && !isLocalizableString(option.localizedLabel)) return false;
    values.add(option.value);
  }

  if (descriptor.defaultValue === undefined) return true;
  return typeof descriptor.defaultValue === "string" && values.has(descriptor.defaultValue);
};

const isValidBooleanDescriptor = (descriptor: Record<string, unknown>) =>
  descriptor.defaultValue === undefined || typeof descriptor.defaultValue === "boolean";

const isValidHarnessParamDescriptor = (descriptor: Record<string, unknown>) => {
  if (descriptor.type === "select" && isValidSelectDescriptor(descriptor)) return true;
  if (descriptor.type === "boolean" && isValidBooleanDescriptor(descriptor)) return true;
  return false;
};

const normalizeHarnessParams = (schema: unknown) => {
  if (schema === undefined) return { params: undefined, invalidParams: [] };
  if (!isRecord(schema)) return { params: undefined, invalidParams: ["params"] };

  const params: Record<string, unknown> = {};
  const invalidParams: string[] = [];

  for (const [key, descriptor] of Object.entries(schema)) {
    if (isRecord(descriptor) && isValidHarnessParamDescriptor(descriptor)) {
      params[key] = descriptor;
      continue;
    }
    invalidParams.push(key);
  }

  return { params, invalidParams };
};

const isValidConnectionTransport = (connection: DeclaredExtensionConnection) => {
  if (connection.transport === "http")
    return Array.isArray(connection.allowedMethods) && Array.isArray(connection.allowedPathPrefixes);
  return connection.transport === "mcp" && connection.auth?.type === "oauth" && Array.isArray(connection.allowedTools);
};

const registerConnections = (ext: NormalizedExtension, source: LoadedExtensionSource, runtime: Accumulator) => {
  const connections = uniqueContributions({
    ext,
    source,
    runtime,
    kind: "connection",
    contributions: contributionArray<DeclaredExtensionConnection>(source.definition.connections),
  });
  for (const connection of connections) {
    if (!isRecord(connection) || typeof connection.id !== "string" || !isLocalizableString(connection.label)) continue;
    if (connection.scope !== undefined && connection.scope !== "project" && connection.scope !== "global") continue;
    if (!isValidConnectionTransport(connection)) continue;
    const auth = connection.auth;
    if (auth?.type !== "bearer" && auth?.type !== "header" && auth?.type !== "oauth") {
      runtime.diagnostics.push(
        createDiagnostic({
          code: "invalid_connection_auth",
          message: `Connection "${connection.id}" must declare a supported authentication type.`,
          extensionId: ext.id,
          sourcePath: source.sourcePath,
        }),
      );
      continue;
    }
    const tokenHttp = connection.transport === "http" && auth.type !== "oauth";
    const baseUrl = tokenHttp && "baseUrl" in connection ? connection.baseUrl : undefined;
    const origin = readExtensionConnectionOrigin(baseUrl);
    if (baseUrl !== undefined && !origin) {
      runtime.diagnostics.push(
        createDiagnostic({
          code: "invalid_connection_origin",
          message: `Connection "${connection.id}" baseUrl must be an HTTPS or loopback HTTP origin without a path, query, or fragment.`,
          extensionId: ext.id,
          sourcePath: source.sourcePath,
        }),
      );
      continue;
    }
    const record: RuntimeConnectionRecord = {
      ...contributionRecordBase(ext, source, "connection", connection.id),
      contribution: { ...connection, ...(origin && { baseUrl: origin }) } as RuntimeConnectionRecord["contribution"],
    };
    runtime.connections.push(record);
  }
};

const registerHarnesses = (ext: NormalizedExtension, source: LoadedExtensionSource, runtime: Accumulator) => {
  const harnesses = uniqueContributions({
    ext,
    source,
    runtime,
    kind: "harness",
    contributions: contributionArray<HarnessProvider>(source.definition.harnesses),
  });
  for (const provider of harnesses) {
    if (!isRecord(provider) || typeof provider.id !== "string" || !isLocalizableString(provider.label)) continue;
    if (
      typeof provider.start !== "function" ||
      typeof provider.resume !== "function" ||
      typeof provider.capabilities !== "function"
    ) {
      continue;
    }
    const normalizedParams = normalizeHarnessParams(provider.params);
    for (const invalidParam of normalizedParams.invalidParams) {
      runtime.diagnostics.push(
        createDiagnostic({
          code: "invalid_harness_params",
          message: `Harness "${provider.id}" params only select and boolean descriptors are supported.`,
          extensionId: ext.id,
          sourcePath: source.sourcePath,
          metadata: { harnessId: provider.id, param: invalidParam },
        }),
      );
    }
    const normalizedProvider = { ...provider, params: normalizedParams.params };
    const record: RuntimeHarnessRecord = {
      ...contributionRecordBase(ext, source, "harness", provider.id),
      packagePath: source.originalPackagePath ?? source.packagePath,
      provider: normalizedProvider as RuntimeHarnessRecord["provider"],
    };
    runtime.harnesses.push(record);
  }
};

const registerWorkspaceTypes = (ext: NormalizedExtension, source: LoadedExtensionSource, runtime: Accumulator) => {
  const workspaceTypes = uniqueContributions({
    ext,
    source,
    runtime,
    kind: "workspace-type",
    contributions: contributionArray<WorkspaceTypeProvider>(source.definition.workspaceTypes),
  });
  for (const provider of workspaceTypes) {
    if (!isRecord(provider) || typeof provider.id !== "string" || !isLocalizableString(provider.label)) continue;
    if (typeof provider.create !== "function" || typeof provider.resolve !== "function") continue;
    const record: RuntimeWorkspaceTypeRecord = {
      ...contributionRecordBase(ext, source, "workspace-type", provider.id),
      provider: provider as RuntimeWorkspaceTypeRecord["provider"],
    };
    runtime.workspaceTypes.push(record);
  }
};

export const registerProviders = (ext: NormalizedExtension, source: LoadedExtensionSource, runtime: Accumulator) => {
  registerConnections(ext, source, runtime);
  registerHarnesses(ext, source, runtime);
  registerWorkspaceTypes(ext, source, runtime);
};
