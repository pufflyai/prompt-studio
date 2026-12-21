import { tmpdir } from "node:os";
import { join } from "node:path";
import type { SwitchPhase } from "pst-db";
export const switchInput = (home: string) => ({
  home,
  startedAt: 129,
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
  await convertSqliteHome({ ...switchInput(home), deviceId, ...connected }, (phase) => {
    if (phase === stop) process.kill(process.pid, "SIGKILL");
  });
}
