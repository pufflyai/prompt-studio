import { existsSync, statSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { type ExtensionApiMode, legacyExtensionApi } from "pstdio-api-contracts/extension-host";
import { readAcceptedRevision } from "pstdio-extensions";
import { runExtensionPreparation } from "./extension-preparation";

const readRequirements = async (path: string) => {
  const manifest = JSON.parse(await readFile(join(path, "package.json"), "utf8"));
  return Object.keys(manifest.dependencies ?? {}).filter(
    (name) => !Object.hasOwn(manifest.optionalDependencies ?? {}, name) && /^(?:@[\w.-]+\/)?[\w-][\w.-]*$/.test(name),
  );
};
const requirements = new Map<
  string,
  { metadata: string; fingerprint: string; names: Promise<string[]>; resolved?: string[] }
>();

// node_modules is outside the source fingerprint. Check presence independently,
// including workspace packages installed in an ancestor directory.
export function* dependencyManifests(path: string, name: string) {
  for (let dir = path; ; dir = dirname(dir)) {
    yield join(dir, "node_modules", name, "package.json");
    if (dirname(dir) === dir) return;
  }
}
const installed = (path: string, name: string) => {
  for (const manifest of dependencyManifests(path, name)) if (existsSync(manifest)) return true;
  return false;
};
const observers = new Set<(path: string, names: string[]) => void>();
export const observeRequirements = (listener: (path: string, names: string[]) => void) => {
  observers.add(listener);
  return () => observers.delete(listener);
};
export const knownRequirements = (path: string) => requirements.get(path)?.resolved;

export const liveSourceHealth = async (path: string) => {
  const manifest = join(path, "package.json");
  try {
    // Only the manifest supplies dependency names. Avoid entering the preparation
    // queue again while installs or reloads are evaluating unrelated code.
    const info = statSync(manifest, { bigint: true, throwIfNoEntry: false });
    if (!info) return { code: "extension_manifest_not_found", message: `Missing extension manifest at ${manifest}.` };
    const metadata = `${info.dev}:${info.ino}:${info.size}:${info.mtimeNs}:${info.ctimeNs}`;
    let cached = requirements.get(path);
    if (cached?.metadata !== metadata) {
      const [fingerprint] = await runExtensionPreparation<string[]>(
        "source.fingerprint",
        { sourcePaths: [path] },
        { preserveActiveContinuation: true },
      );
      cached = requirements.get(path);
      if (cached && cached.fingerprint === fingerprint) cached.metadata = metadata;
      else {
        cached = { metadata, fingerprint: fingerprint!, names: readRequirements(path) };
        requirements.set(path, cached);
        if (requirements.size > 1000) requirements.delete(requirements.keys().next().value!);
      }
    }
    const names = await cached.names;
    if (requirements.get(path) === cached && !cached.resolved) {
      cached.resolved = names;
      for (const observe of observers) observe(path, names);
    }
    const missing = names.filter((name) => !installed(path, name));
    if (missing.length)
      return {
        code: "extension_import_failed",
        message: `Missing dependencies declared in ${manifest}: ${missing.join(", ")}. Install the project's locked dependencies.`,
      };
  } catch (error) {
    requirements.delete(path);
    return { code: "extension_import_failed", message: `Cannot inspect ${manifest}: ${String(error)}` };
  }
};

export const installedSourceIssue = async (path: string, extensionApiMode: ExtensionApiMode = legacyExtensionApi) => {
  const accepted = await readAcceptedRevision(path, extensionApiMode);
  if (accepted && !accepted.prebuiltRelease) return liveSourceHealth(path);
};
