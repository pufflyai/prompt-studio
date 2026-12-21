import { existsSync, lstatSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { strToU8, zipSync } from "fflate";
import { bundledDatabase } from "pst-api/app";
import { legacyExtensionApi, recordsExtensionApi } from "pst-api-contracts/extension-host";
import { readLogTail, redactSensitiveText, resolveDefaultLogPath } from "pst-logging";
import { resolvePstHome, resolvePstRuntimeDescriptorPath } from "pst-paths";
import { CLI_VERSION } from "./cli-version";
import { discoverRuntime } from "./runtime/runtime-descriptor";

// Only export operational fields. Even a redacted error message can contain a prompt, SQL or a file.
const identifier = (value: unknown) =>
  typeof value === "string" && /^[\w.@+-]{1,160}$/.test(value) ? value : undefined;
const errorSummary = (value: unknown, depth = 0): unknown => {
  if (!value || typeof value !== "object" || depth >= 32) return;
  const error = value as Record<string, unknown>;
  const frames =
    typeof error.stack === "string"
      ? error.stack.split("\n").flatMap((line) => {
          const frame = /^\s*at .*?([\w.-]+\.[cm]?[jt]sx?:\d+:\d+)\)?$/.exec(line);
          return frame ? [frame[1]] : [];
        })
      : [];
  return {
    name: identifier(error.name),
    code: identifier(error.code),
    frames,
    cause: errorSummary(error.cause, depth + 1),
  };
};
const redact = (_key: string, value: unknown) =>
  typeof value === "string" ? redactSensitiveText(value, [process.env.PSTDIO_API_TOKEN ?? ""]) : value;
const logSummary = (line: string) => {
  try {
    const entry = JSON.parse(line);
    if (!entry || !identifier(entry.event)) return [];
    return [
      JSON.stringify(
        {
          time:
            typeof entry.time === "string" && Number.isFinite(Date.parse(entry.time))
              ? new Date(entry.time).toISOString()
              : undefined,
          level: typeof entry.level === "number" ? entry.level : undefined,
          event: entry.event,
          service: identifier(entry.service),
          component: identifier(entry.component),
          extensionId: identifier(entry.extensionId),
          commandId: identifier(entry.commandId),
          viewId: identifier(entry.viewId),
          status: typeof entry.status === "number" ? entry.status : undefined,
          err: errorSummary(entry.err),
        },
        redact,
      ),
    ];
  } catch {
    return [];
  }
};
const installed = (home: string) => {
  const root = join(home, "extensions");
  if (!existsSync(root)) return [];
  return readdirSync(root, { withFileTypes: true }).flatMap((entry) => {
    if (!entry.isDirectory() && !entry.isSymbolicLink()) return [];
    try {
      const manifest = join(root, entry.name, "package.json");
      const stat = lstatSync(manifest);
      if (!stat.isFile() || stat.size > 1024 * 1024) return [];
      const { name, publisher, version } = JSON.parse(readFileSync(manifest, "utf8"));
      if (!identifier(name) || !identifier(publisher)) return [];
      return [
        {
          id: `${publisher}.${name}`,
          version: identifier(version),
          source: entry.isSymbolicLink() ? "linked" : "installed",
        },
      ];
    } catch {
      return [];
    }
  });
};

type Inventory = { id: string; version?: string; source: string }[];
export const readRuntimeInventory = async (): Promise<Inventory | undefined> => {
  try {
    const signal = AbortSignal.timeout(2000);
    const runtime = await discoverRuntime(resolvePstRuntimeDescriptorPath(), { signal });
    if (runtime.state !== "healthy") return;
    const { origin, token } = runtime.descriptor;
    const response = await fetch(`${origin}/runtime/diagnostics/extensions`, {
      headers: { authorization: `Bearer ${token}` },
      signal,
      redirect: "error",
    });
    if (!response.ok) return;
    const items = await response.json();
    if (!Array.isArray(items)) return;
    return items.flatMap(({ id, version, source }) =>
      identifier(id) && ["git", "registry", "local_path"].includes(source)
        ? [{ id, version: identifier(version), source }]
        : [],
    );
  } catch {
    return;
  }
};

export const exportDiagnostics = (
  out: string,
  home = resolvePstHome(),
  path = resolveDefaultLogPath(),
  inventory?: Inventory,
) => {
  const database = bundledDatabase(home);
  const apiVersions = { pglite: legacyExtensionApi.apiVersion, sqlite: recordsExtensionApi.apiVersion, mixed: null };
  const metadata = {
    appVersion: CLI_VERSION,
    apiVersion: apiVersions[database.databaseEngine],
    platform: process.platform,
    arch: process.arch,
    ...database,
    inventory: inventory ? "runtime" : "offline-home-only",
    extensions: inventory ?? installed(home),
  };
  const logs = readLogTail(path, 1000).split("\n").flatMap(logSummary).join("\n");
  const desktop = join(home, "desktop-runtime.log");
  // Unstructured early startup output can contain arbitrary user content. Retain only failure codes and source locations.
  const startup = existsSync(desktop)
    ? readLogTail(desktop, 100)
        .split("\n")
        .flatMap(
          (line) =>
            redactSensitiveText(line, [process.env.PSTDIO_API_TOKEN ?? ""], 8192).match(
              /\b(?:EACCES|EADDRINUSE|ECONNREFUSED|ENOENT|ENOSPC|EPERM|ETIMEDOUT|Error|TypeError|RangeError|SyntaxError)\b|[\w.-]+\.[cm]?[jt]sx?:\d+:\d+/g,
            ) ?? [],
        )
        .join("\n")
    : "";
  const archive = zipSync({
    "diagnostics.json": strToU8(JSON.stringify(metadata, redact, 2)),
    "logs.jsonl": strToU8(logs),
    "desktop-runtime.log": strToU8(startup),
  });
  writeFileSync(out, archive, { flag: "wx", mode: 0o600 });
  return out;
};
