import { beforeAll, expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { folderProjectInput } from "../helpers/folder-project";
import { publishConversionFixture } from "./conversion-extension.fixture";
import { buildBinary } from "./packaged-helpers";
import { startRegistryWireFixture } from "./registry-wire.fixture";
import { startCutoverCloud } from "./sqlite-cutover-cloud.fixture";
import { cutoverDevice } from "./sqlite-cutover-device.fixture";

beforeAll(buildBinary, 300_000);
type Runtime = Awaited<ReturnType<Awaited<ReturnType<typeof cutoverDevice>>["start"]>>;
const confirmIncomplete = async (device: Runtime, id: string) => {
  const until = Date.now() + 15000;
  const choices = new Set<string>();
  while (Date.now() < until) {
    const status = await device.status(id);
    if (status.state === "synced") break;
    for (const source of status.sources ?? []) {
      if (!source.continuationId || (source.id !== "records" && source.id !== "private") || choices.has(source.id))
        continue;
      await device.client.account.continueProjectSync(id, source.id, source.continuationId);
      choices.add(source.id);
    }
    if (choices.size === 2) break;
    await Bun.sleep(100);
  }
  return choices;
};
const synced = async (device: Runtime, id: string, label: string) => {
  const until = Date.now() + 15000;
  let status = await device.status(id);
  while (status.state !== "synced" || !status.offlineReady) {
    if (Date.now() > until) throw new Error(`${label} ${JSON.stringify(status).slice(0, 1800)}`);
    await Bun.sleep(100);
    status = await device.status(id);
  }
};
const upgraded = async (device: Runtime, id: string) => {
  const until = Date.now() + 15000;
  while (Date.now() < until) {
    const progress = await device.status(id);
    if (
      progress.state === "needs-attention" &&
      progress.sources?.some((source) => source.error?.includes("This project was upgraded on another device"))
    ) {
      expect(progress.offlineReady).toBe(false);
      return;
    }
    await Bun.sleep(100);
  }
  throw new Error("Old device did not report the project upgrade");
};

const converged = async (device: Runtime, id: string) => {
  const until = Date.now() + 15000;
  let value = await device.command(id, "observe");
  while (Date.now() < until && (!Array.isArray(value) || value[0] !== 42 || value[1] !== 99)) {
    await Bun.sleep(125);
    value = await device.command(id, "observe");
  }
  expect(value).toEqual([42, 99]);
};

const addSession = async (device: Runtime, id: string, name: string) => {
  const { id: sessionId } = await device.client.sessions.create(id, {
    title: name,
    prompt: name,
    agent: "pstdio.notes.harness.worker",
  });
  const until = Date.now() + 15000;
  while ((await device.client.sessions.get(sessionId)).status !== "completed") {
    if (Date.now() > until) throw new Error("Test session did not finish");
    await Bun.sleep(125);
  }
  return { id: sessionId, name };
};
const transcripts = async (device: Runtime, project: string, sessions: Awaited<ReturnType<typeof addSession>>[]) => {
  for (const session of sessions) {
    const until = Date.now() + 20000;
    while (true) {
      if ((await device.client.sessions.query(project)).items.some((row) => row.id === session.id)) {
        const { messages } = await device.client.sessions.getConversation(session.id);
        const replies = messages
          .filter((row) => row.role === "assistant")
          .flatMap((row) => row.parts)
          .filter((part) => part.type === "text")
          .map((part) => part.text);
        if (replies.length) {
          expect(replies).toEqual([`Reply from ${session.name}`]);
          break;
        }
      }
      if (Date.now() > until) throw new Error(`Missing session transcript for ${session.name}`);
      await Bun.sleep(150);
    }
  }
};
type Cutover = "bridge" | "confirm" | "offline" | "concurrent" | "history" | "items";
const scenario = async (mode: Cutover) => {
  await using cleanup = new AsyncDisposableStack();
  const root = await mkdtemp(join(tmpdir(), "pst-cutover-"));
  cleanup.defer(() => rm(root, { recursive: true, force: true }));
  const registry = await startRegistryWireFixture();
  cleanup.defer(() => registry.close());
  const cloud = await startCutoverCloud(root);
  cleanup.defer(cloud.stop);
  const a = await cutoverDevice(cloud, registry.origin);
  cleanup.defer(a.close);
  const b = await cutoverDevice(cloud, registry.origin);
  cleanup.defer(b.close);
  await publishConversionFixture(registry, root, "legacy");
  const first = await a.start("legacy");
  const name = "Cutover";
  const { id } = await first.client.projects.create(folderProjectInput({ name }, a.folder));
  const installedA = await first.install(id);
  expect(await first.command(id, "counter")).toBe(41);
  await first.login();
  await first.client.account.syncProject(id);
  await synced(first, id, "first upload");
  const second = await b.start("legacy");
  await second.login();
  await second.client.projects.bindEnvironment(id, {
    environmentId: second.environmentId,
    ...folderProjectInput({ name }, b.folder),
  });
  const installedB = await second.install(id);
  await synced(second, id, "second download");
  expect(await second.command(id, "observe")).toEqual([41, null]);
  const sessions =
    mode === "history"
      ? [await addSession(first, id, "First device"), await addSession(second, id, "Second device")]
      : [];
  if (sessions.length) {
    await transcripts(first, id, sessions);
    await transcripts(second, id, sessions);
    await synced(second, id, "personal history");
    await synced(first, id, "personal history");
  }
  await cloud.disconnect();
  expect(await second.command(id, "offline")).toBe(99);
  await b.stop();
  cloud.reconnect();
  await synced(first, id, "before conversion");
  if (mode === "items") await first.localItems(id, "seed", "first");
  // Both devices must map pending and confirmed KV edits using the new package's declaration.
  await publishConversionFixture(registry, root, "records");
  if (mode === "concurrent") await Promise.all([first.convert(id), second.convert(id)]);
  else await first.convert(id, mode === "confirm");
  const start = async (device: typeof a, installed: string) => {
    const next = await device.start("records");
    await next.upgrade(id, installed);
    return next;
  };
  const [founder, peer] =
    mode === "concurrent"
      ? await Promise.all([start(a, installedA), start(b, installedB)])
      : ([await start(a, installedA), undefined] as const);
  if (mode === "confirm") expect(await confirmIncomplete(founder, id)).toEqual(new Set(["records", "private"]));
  await synced(founder, id, "first device");
  if (!peer) expect(await founder.command(id, "observe")).toEqual([41, null]);
  expect(await founder.command(id, "counter")).toMatchObject({ before: 41, after: 42 });
  await synced(founder, id, "new edit");
  if (mode === "offline") {
    // The device never connects to the frozen v1 relay and has no bridge receipts.
    await second.convert(id, true);
  } else if (!peer) {
    const late = await b.start("legacy");
    await upgraded(late, id);
    expect(await late.command(id, "observe")).toEqual([41, 99]);
    if (mode === "items") await late.localItems(id, "seed", "second");
    await late.convert(id);
  }
  const adopter = peer ?? (await start(b, installedB));
  await synced(adopter, id, "adopter");
  await converged(adopter, id);
  await synced(founder, id, "after adoption");
  await converged(founder, id);
  await transcripts(founder, id, sessions);
  await transcripts(adopter, id, sessions);
  if (mode === "items") {
    await synced(adopter, id, "local items");
    await synced(founder, id, "received items");
    await adopter.localItems(id, "check", "second");
    await founder.localItems(id, "check", "first");
  }
};

test(
  "a complete packaged device founds automatically and a returning device keeps its offline edit",
  () => scenario("bridge"),
  120_000,
);
test(
  "a pre-bridge home needs a separate choice for each incomplete space before peers can adopt",
  () => scenario("confirm"),
  120_000,
);

test(
  "a device offline throughout cutover skips the bridge and adopts without losing its pending edit",
  () => scenario("offline"),
  120_000,
);
test(
  "two packaged devices starting SQLite together converge with their pending and new edits",
  () => scenario("concurrent"),
  120_000,
);

test("two devices retain both private session transcripts after the relay cutover", () => scenario("history"), 120_000);

test(
  "packaged devices merge views, team preferences and project skills and recover conflicting defaults",
  () => scenario("items"),
  120_000,
);

test("SQLite installs published tools on a new device and follows remote enablement changes", async () => {
  await using cleanup = new AsyncDisposableStack();
  const root = await mkdtemp(join(tmpdir(), "pst-tool-sync-"));
  cleanup.defer(() => rm(root, { recursive: true, force: true }));
  const registry = await startRegistryWireFixture();
  cleanup.defer(() => registry.close());
  const cloud = await startCutoverCloud(root);
  cleanup.defer(cloud.stop);
  const a = await cutoverDevice(cloud, registry.origin);
  cleanup.defer(a.close);
  const b = await cutoverDevice(cloud, registry.origin);
  cleanup.defer(b.close);
  await publishConversionFixture(registry, root, "records");
  const author = await a.start("records");
  const name = "Shared project tools";
  const { id } = await author.client.projects.create(folderProjectInput({ name }, a.folder));
  const instanceId = await author.install(id);
  await author.login();
  await author.client.account.syncProject(id);
  await synced(author, id, "new project");
  const change = async (body: object) => {
    const current = await author.publication(id);
    if (!current) throw new Error("Missing installed extension");
    await author.changePublication(id, { ...body, expectedRevision: current.revision });
    await synced(author, id, "published tool change");
  };
  await change({ kind: "publish", instanceId });
  const published = (await author.publication(id))?.value;
  expect(published).toMatchObject({ enabled: true, version: "2.0.0" });
  const reader = await b.start("records");
  await reader.login();
  await reader.client.projects.bindEnvironment(id, {
    environmentId: reader.environmentId,
    ...folderProjectInput({ name }, b.folder),
  });
  await synced(reader, id, "downloaded project");
  const check = async (enabled: boolean) => {
    const deadline = Date.now() + 10000;
    while (true) {
      const choice = (await reader.publication(id))?.value;
      const installed = (await reader.client.extensions.listProject(id)).extensions.find(
        (row) => row.extensionId === "pstdio.notes",
      );
      if (choice?.enabled === enabled && installed?.enabled === enabled) {
        expect(choice.revision).toBe(published!.revision);
        expect(installed.version).toBe("2.0.0");
        return;
      }
      if (Date.now() > deadline)
        throw new Error(
          `Expected enabled=${enabled}, received ${JSON.stringify({ choice, installed: installed?.enabled, status: await reader.status(id) }).slice(0, 1000)}`,
        );
      await Bun.sleep(100);
    }
  };
  await check(true);
  expect(await reader.command(id, "observe")).toEqual([null, null]);
  for (const enabled of [false, true]) {
    await change({ kind: "enabled", extensionId: "pstdio.notes", enabled });
    await check(enabled);
  }
  expect(await reader.command(id, "observe")).toEqual([null, null]);
}, 120000);
