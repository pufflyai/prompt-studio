import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import type { SwitchPhase } from "pst-db";
export const switchInput = (home: string) => ({
  home,
  release: "0.53.0",
  deviceId: "device",
  projects: [],
});
export const interruptLocalUpgrade = async (
  home: string,
  phase: SwitchPhase,
  deviceId = "device",
  projectId?: string,
) => {
  const child = Bun.spawn(
    [process.execPath, import.meta.path, home, phase, deviceId, ...(projectId ? [projectId] : [])],
    {
      stdout: "ignore",
      stderr: "pipe",
    },
  );
  const errors = await new Response(child.stderr).text();
  await child.exited;
  if (child.signalCode !== "SIGKILL") throw new Error(`Upgrade did not reach ${phase}. ${errors}`);
};
const connectedInput = async (home: string, deviceId: string, workbenchId: string) => {
  const { createNativeStore } = await import("../account/native-store");
  const { fetchNativeSyncSpaces } = await import("../relay/native-relay-access");
  const login = await createNativeStore(join(home, "native-account.json")).read();
  if (!login || login.deviceId !== deviceId || new URL(login.managerOrigin).hostname !== "127.0.0.1")
    throw new Error("Missing packaged test account");
  const { accountId, managerOrigin, relayOrigin, token } = login;
  const { project: space, personal } = await fetchNativeSyncSpaces({
    managerOrigin,
    accountId,
    workbenchId,
    credential: token,
  });
  return {
    projects: [{ accountId, managerOrigin, relayOrigin, workbenchId, space, personal }],
    privateOwner: { accountId, managerOrigin },
  };
};
const packagedReplacement = async (home: string) => {
  const installedSourcePath = process.env.PSTDIO_TEST_UPGRADE_PATH;
  if (!installedSourcePath) return {};
  const ref = process.env.PSTDIO_EXTENSION_RELEASE_REF;
  if (
    home !== process.env.PSTDIO_HOME ||
    !/^pst-packaged-conversion-[A-Za-z0-9]{6}$/.test(basename(dirname(home))) ||
    !ref ||
    !/^psx:http:\/\/127\.0\.0\.1:\d+$/.test(ref)
  )
    throw new Error("Expected an isolated conversion fixture and local registry");
  const { recordsExtensionApi } = await import("pst-api-contracts/extension-host");
  const { hashExtensionSource } = await import("pst-extensions/authoring");
  const { prepareNamedSource } = await import("../../features/extensions/extension-source-checkout");
  const { importPreparedReleaseBundle } = await import("../../features/extensions/prepared-release-bundle");
  const next = await prepareNamedSource(
    "pstdio.notes",
    join(dirname(home), "replacement"),
    undefined,
    undefined,
    ref,
    false,
    recordsExtensionApi,
  );
  const preparedRevision =
    "preparedRelease" in next
      ? next.preparedRelease
      : next.runtimeBundle &&
        (await importPreparedReleaseBundle(
          next.runtimeBundle,
          next.path,
          hashExtensionSource(next.path),
          false,
          recordsExtensionApi,
        ));
  if (!preparedRevision?.prebuiltRelease || preparedRevision.manifest.version !== "2.0.0")
    throw new Error("Missing packaged Records replacement");
  return { extensionUpgrades: [{ installedSourcePath, preparedRevision }] };
};
if (import.meta.main && process.argv[2] === "--packaged") {
  const [, , , root, deviceId, projectId, action, device] = process.argv;
  if (!/^pst-packaged-conversion-[A-Za-z0-9]{6}$/.test(root) || !deviceId)
    throw new Error("Expected an isolated packaged fixture and its device ID");
  const home = join(tmpdir(), root, "home");
  if (action) {
    if (!projectId || !/^[a-f0-9-]{36}$/.test(projectId) || !["first", "second"].includes(device))
      throw new Error("Missing packaged project fixture");
    const { addPackagedItems, checkPackagedItems } = await import("./cutover-items.fixture");
    if (action === "seed") await addPackagedItems(home, projectId, device);
    else if (action === "check") await checkPackagedItems(home, projectId, device);
    else throw new Error("Unknown cutover action");
  } else await interruptLocalUpgrade(home, "installed-core", deviceId, projectId);
} else if (import.meta.main) {
  const { convertSqliteHome } = await import("./preferences");
  const [home, stop, deviceId = "device", projectId] = process.argv.slice(2);
  const connected = projectId ? await connectedInput(home, deviceId, projectId) : {};
  const replacements = await packagedReplacement(home);
  await convertSqliteHome({ ...switchInput(home), deviceId, ...connected, ...replacements }, (phase) => {
    if (phase === stop) process.kill(process.pid, "SIGKILL");
  });
}
