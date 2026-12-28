import { expect } from "bun:test";
import { copyFileSync, mkdirSync, mkdtempSync, statSync, utimesSync, writeFileSync } from "node:fs";
import { rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { EXTENSION_API_VERSION } from "pst-api-contracts/extension-kernel";
import type { PreparedHostObservation } from "./prepared-host.fixture";

const roots: string[] = [];
const children = new Set<ReturnType<typeof Bun.spawn>>();
export const cleanup = async () => {
  for (const child of children) child.kill();
  await Promise.all([...children].map((child) => child.exited));
  children.clear();
  // Windows can keep a just-exited copied host executable locked for a moment.
  for (const root of roots.splice(0)) await rm(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
};

const observeHost = async (executable: string, home: string, source: string, scenario: string) => {
  const args = [executable, join(import.meta.dir, "prepared-host.fixture.ts"), source];
  if (scenario === "live-upgrade") args.push(executable);
  const child = Bun.spawn(args, {
    env: { ...process.env, PSTDIO_HOME: home },
    stdin: "ignore",
    stdout: "pipe",
    stderr: "pipe",
  });
  children.add(child);
  const [capture, live] = child.stdout.tee();
  // Preserve an outstanding phase start even when a child never reaches its final record.
  const forwarding = live.pipeTo(
    new WritableStream({
      write: (chunk) => {
        process.stdout.write(chunk);
      },
    }),
  );
  const [stdout, stderr, exitCode] = await Promise.all([
    new Response(capture).text(),
    new Response(child.stderr).text(),
    child.exited,
    forwarding,
  ]);
  children.delete(child);
  const record = stdout.split("\n").find((line) => line.startsWith("PSTDIO_PREPARED_HOST_OBSERVATION "));
  expect(exitCode, `${stderr}\n${stdout}`).toBe(0);
  expect(record, stdout).toBeDefined();
  const observation = JSON.parse(record!.slice("PSTDIO_PREPARED_HOST_OBSERVATION ".length)) as PreparedHostObservation;
  console.log(JSON.stringify({ scenario, ...observation }));
  expect(observation.error).toBeUndefined();
  expect(observation.value).toBe("prepared-value");
  const phases = ["read-accepted"];
  if (scenario === "live-upgrade" || scenario === "cold-host") phases.push("prepare", "accept");
  phases.push("load", "execute");
  if (scenario === "live-upgrade") phases.push("upgrade");
  phases.push("stop-workers");
  expect(observation.phases.map(({ name, state }) => ({ name, state }))).toEqual(
    phases.map((name) => ({ name, state: "completed" })),
  );
  return observation;
};

const createHost = () => {
  const root = mkdtempSync(join(tmpdir(), "prepared-host-compatibility-"));
  roots.push(root);
  const source = join(root, "source");
  const home = join(root, "home");
  const hostDirectory = join(root, "host");
  mkdirSync(source);
  mkdirSync(hostDirectory);
  const executable = join(hostDirectory, process.platform === "win32" ? "bun.exe" : "bun");
  // Change only a disposable executable's build stamp, never the running test binary.
  copyFileSync(process.execPath, executable);
  writeFileSync(
    join(source, "package.json"),
    JSON.stringify({
      name: "prepared-host-compatibility",
      publisher: "test",
      version: "1.0.0",
      main: "./extension.ts",
      engines: { pstdio: `^${EXTENSION_API_VERSION}` },
    }),
  );
  writeFileSync(
    join(source, "extension.ts"),
    'export default { commands: [{ id: "value", ref: { kind: "command", id: "value" }, title: "Value", run: async () => "prepared-value" }] };',
  );

  return { executable, home, source };
};

export const runLiveUpgrade = async () => {
  const { executable, home, source } = createHost();
  const live = await observeHost(executable, home, source, "live-upgrade");
  const upgraded = live.upgraded!;
  expect(upgraded.version).toBe("1.0.1");
  expect(upgraded.host).toBe(live.prepared!.host);
  expect(upgraded.id).not.toBe(live.prepared!.id);

  const replaced = await observeHost(executable, home, source, "restart-after-upgrade");
  expect(replaced.host.executableMtimeMs).not.toBe(live.host.executableMtimeMs);
  expect(replaced.acceptedBefore).toEqual({ id: upgraded.id, host: upgraded.host, runnable: false });
  expect(replaced.prepared!.host).not.toBe(upgraded.host);
  expect(replaced.prepared!.id).not.toBe(upgraded.id);
  expect(replaced.prepared!.entryPath).not.toBe(upgraded.entryPath);
};

export const runCompatibility = async () => {
  const { executable, home, source } = createHost();
  const first = await observeHost(executable, home, source, "cold-host");
  expect(first.acceptedBefore).toBeNull();
  const restarted = await observeHost(executable, home, source, "same-build-restart");
  expect(restarted.acceptedBefore).toEqual({ id: first.prepared!.id, host: first.prepared!.host, runnable: true });
  expect(restarted.prepared).toEqual(first.prepared);
  expect(restarted.artifact).toEqual(first.artifact);

  const stamp = statSync(executable);
  utimesSync(executable, stamp.atime, new Date(stamp.mtimeMs + 2000));
  const replaced = await observeHost(executable, home, source, "replaced-host-build");
  expect(replaced.host.executable).toBe(first.host.executable);
  expect(replaced.host.executableMtimeMs).not.toBe(first.host.executableMtimeMs);
  expect(replaced.host.bunVersion).toBe(first.host.bunVersion);
  expect(replaced.host.bunRevision).toBe(first.host.bunRevision);
  // Keep the adopted inputs, but reject output compiled by a different host build.
  expect(replaced.acceptedBefore).toEqual({ id: first.prepared!.id, host: first.prepared!.host, runnable: false });
  expect(replaced.prepared!.host).not.toBe(first.prepared!.host);
  expect(replaced.prepared!.id).not.toBe(first.prepared!.id);
  expect(replaced.prepared!.entryPath).not.toBe(first.prepared!.entryPath);
};
