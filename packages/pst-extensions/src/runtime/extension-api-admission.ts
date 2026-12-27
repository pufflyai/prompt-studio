import { type ExtensionApiMode, recordsExtensionApi } from "pst-api-contracts/extension-host";
import { parseExtensionApiDeclaration } from "pst-api-contracts/extension-kernel";
import { canLoadOnProvider } from "./host-api-compatibility";

/**
 * Who compared `engines.pstdio` with `EXTENSION_API_VERSION`: the host that loads the
 * extension, or the pst that checks a source folder without a host.
 */
export type ExtensionApiProvider = "host" | "pst";
export type ExtensionApiOptions = { apiProvider?: ExtensionApiProvider; extensionApiMode?: ExtensionApiMode };

// The pst running a source check can be a different release than the user's host.
const PST_CHECK_NOTE =
  "If your Prompt Studio host runs a different release than this pst, use the pst from that release, or install the extension and run `pst extensions check` in the linked project so the host checks it.";

const apiVersionRepair = (targetsOlderApi: boolean, upgradable: boolean, version: string) => {
  if (!targetsOlderApi) return "Update Prompt Studio, or use a build of the extension for this host.";
  if (upgradable) return "Upgrade the extension to its build for this host.";
  return `Fix the extension source: make it work with extension API ${version}, then add "^${version}" to engines.pstdio in its package.json.`;
};

/**
 * `upgradable` means the host can replace this source with a release built for it. Any other
 * source is owned by whoever wrote it, so the advice is to fix the source itself.
 */
export const getExtensionApiVersionError = (
  name: string,
  declared: string,
  options: ExtensionApiOptions & { upgradable?: boolean } = {},
) => {
  const mode = options.extensionApiMode ?? recordsExtensionApi;
  const version = mode.apiVersion;
  const minimums = parseExtensionApiDeclaration(declared);
  // Catalog builds that predate caret ranges are fixed by upgrading, not by editing their manifest.
  if (!minimums && options.upgradable) {
    return `Extension "${name}" declares engines.pstdio "${declared}", which this host no longer accepts. ${apiVersionRepair(true, true, version)}`;
  }
  if (!minimums) {
    return `Extension "${name}" declares engines.pstdio "${declared}". Declare caret ranges separated by "||", such as "^${version}".`;
  }
  if (canLoadOnProvider(declared, mode)) return null;

  // No term matched, so a term whose minimum is below the host must be on an older breaking line.
  const targetsOlderApi = minimums.every((minimum) => Bun.semver.order(minimum, version) < 0);
  if (options.apiProvider === "pst") {
    const repair = targetsOlderApi
      ? apiVersionRepair(true, false, version)
      : "Update pst to a release with this extension API.";
    return `Extension "${name}" targets extension API ${declared} but this pst provides ${version}. ${repair} ${PST_CHECK_NOTE}`;
  }
  return `Extension "${name}" targets extension API ${declared} but this host provides ${version}. ${apiVersionRepair(targetsOlderApi, options.upgradable === true, version)}`;
};
