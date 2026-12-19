import type { ChildProcess } from "node:child_process";
import { mkdirSync, mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createSyncSpace, openUpdate } from "pstdio-sync/encryption";
import { folderProjectInput } from "../helpers/folder-project";
import { appendAgentText } from "../helpers/verify-agent-text";
import { verifyNativePublicTextEditor, verifyPublicTextEditor } from "../helpers/verify-public-text-editor";
import { stopPendingTestProcesses } from "../scripts/pending-test-processes";
import { type Browser, test as base, chromium, expect, type Route } from "../scripts/playwright-test";
import { PACKAGED_DASHBOARD_BROWSER } from "./packaged-chromium";
import { buildBinary } from "./packaged-helpers";
import { readEncryptedPublicText } from "./packaged-public-text-encryption.fixture";
import {
  type PublicTextDevice,
  publicTextSyncFixture,
  readPublicTextCopy,
  seedPublicTextDevice,
  signInPublicTextDevice,
} from "./packaged-public-text-sync.fixture";
import { signInBrowser, stopProcess } from "./packaged-serve-helpers";
import { uniqueDocument } from "./packaged-sync-document-key.fixture";
import { packagedProjectKey } from "./packaged-sync-project-key.fixture";

interface Resources {
  root: string;
  children: Set<ChildProcess>;
  browser?: Browser;
  fixture?: Awaited<ReturnType<typeof publicTextSyncFixture>>;
}

const test = base.extend<{ resources: Resources }>({
  // biome-ignore lint/correctness/noEmptyPattern: Playwright reads fixture dependency patterns.
  resources: async ({}, use) => {
    const resources: Resources = {
      root: realpathSync(mkdtempSync(join(tmpdir(), "pstdio-public-text-sync-"))),
      children: new Set(),
    };
    const failures: unknown[] = [];
    try {
      await use(resources);
    } catch (error) {
      failures.push(error);
    }
    // Teardown is owned by Playwright even when the test body remains blocked at its deadline.
    await stopPendingTestProcesses().catch((error) => failures.push(error));
    const results = await Promise.allSettled([
      resources.browser?.close(),
      ...[...resources.children].map(stopProcess),
      resources.fixture?.peer.close(),
    ]);
    for (const result of results) if (result.status === "rejected") failures.push(result.reason);
    try {
      rmSync(resources.root, { recursive: true, force: true });
    } catch (error) {
      failures.push(error);
    }
    if (failures.length) throw new AggregateError(failures, "Public text fixture cleanup failed");
  },
});

test.beforeAll(() => {
  if (!process.env.E2E_PACKAGED_BINARY_PATH) buildBinary();
});

for (const presentation of ["native", "installed"] as const) {
  test(`${presentation} and an installed public editor converge across encrypted hosts and recover edits made while the home host is stopped`, async ({
    resources,
  }) => {
    const { root, children } = resources;
    const fixture = await publicTextSyncFixture(root);
    resources.fixture = fixture;
    const start = async (name: string) => {
      const device = await fixture.startDevice(name);
      children.add(device.host.child);
      return device;
    };
    let first = await start("first-home");
    const second = await start("second-home");
    expect(first.host.child.pid).not.toBe(second.host.child.pid);
    expect(first.home).not.toBe(second.home);
    const firstFolder = join(root, "first-folder");
    const secondFolder = join(root, "second-folder");
    mkdirSync(firstFolder);
    mkdirSync(secondFolder);
    const project = await first.client.projects.create(folderProjectInput({ name: "Public text sync" }, firstFolder));
    await seedPublicTextDevice(first, project.id);
    await signInPublicTextDevice(first, fixture.peer.origin);
    await first.client.account.syncProject(project.id);
    // First enrollment uploads the project's encrypted baseline before the editing workload starts.
    await expect
      .poll(async () => (await first.client.account.projectSyncStatus(project.id)).state, { timeout: 30_000 })
      .toBe("synced");
    await signInPublicTextDevice(second, fixture.peer.origin);
    await expect
      .poll(async () => (await second.client.projects.query()).items.some((item) => item.id === project.id), {
        timeout: 30_000,
      })
      .toBe(true);
    await second.client.projects.chooseFolder(project.id, { path: secondFolder, clone: false });
    // The local editor and its file mounts prepare independently of the project download.
    await expect
      .poll(async () => (await second.client.extensions.listCommands(project.id)).commands.map(({ id }) => id), {
        timeout: 30_000,
      })
      .toEqual(
        expect.arrayContaining(["paper.public-text-source.command.seed", "ink.public-text-editor.command.seed"]),
      );
    await expect
      .poll(async () => (await second.client.account.projectSyncStatus(project.id)).state, { timeout: 30_000 })
      .toBe("synced");
    await expect
      .poll(() => readPublicTextCopy(secondFolder, "paper.public-text-source", "selected.md"))
      .toBe("Shared source");

    const browser = await chromium.launch({ headless: true, ...PACKAGED_DASHBOARD_BROWSER });
    resources.browser = browser;
    const open = async (device: PublicTextDevice, value: string, native: boolean) => {
      const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
      await context.addInitScript(() => {
        if (window.top === window) localStorage.setItem("onboarding-complete", "true");
      });
      const page = await context.newPage();
      await signInBrowser(page, device.host.descriptor);
      const route = native ? "native" : "shared";
      await page.goto(`${device.host.baseUrl}/projects/${project.id}/extensions/paper.public-text-source/${route}`);
      // Wait for the installed editor to mount before measuring the source value.
      if (!native)
        await page
          .frameLocator('iframe[title="Installed text editor"]')
          .getByRole("textbox", { name: "Installed editor source" })
          .waitFor({ timeout: 30_000 });
      const editor = native
        ? await verifyNativePublicTextEditor(page, value)
        : await verifyPublicTextEditor(page, true, value);
      const readText = () => (native ? editor.textContent() : editor.inputValue());
      return { context, page, editor, readText };
    };
    const nativeFirst = presentation === "native";
    let left = await open(first, "Shared source", nativeFirst);
    const right = await open(second, "Shared source", false);
    const gate = Promise.withResolvers<void>();
    const held = new Set<string>();
    const admit = (name: string) => async (route: Route) => {
      if (route.request().postDataJSON()?.request?.operation === "submit" && !held.has(name)) {
        held.add(name);
        await gate.promise;
      }
      await route.continue();
    };
    const admitNative = admit(`first ${presentation}`);
    const admitInstalled = admit("installed");
    await left.context.route("**/text-editing/request", admitNative);
    await right.context.route("**/text-editing/request", admitInstalled);
    try {
      // Both presentations must submit through the public API against their common received history.
      await Promise.all([
        left.editor.fill("public-two-host-secret: Shared source"),
        right.editor.fill("Shared source: remote"),
      ]);
      await expect.poll(() => held.size).toBe(2);
    } finally {
      gate.resolve();
    }
    const online = "public-two-host-secret: Shared source: remote";
    await expect.poll(left.readText).toBe(online);
    await expect.poll(right.readText).toBe(online);
    await left.context.unroute("**/text-editing/request", admitNative);
    await right.context.unroute("**/text-editing/request", admitInstalled);

    await fixture.peer.stop();
    for (const device of [first, second])
      await expect.poll(async () => (await device.client.account.projectSyncStatus(project.id)).state).toBe("offline");
    await Promise.all([left.editor.fill(`offline first: ${online}`), right.editor.fill(`${online}: offline second`)]);
    await expect.poll(left.readText).toBe(`offline first: ${online}`);
    await expect.poll(right.readText).toBe(`${online}: offline second`);
    await expect
      .poll(() => readPublicTextCopy(firstFolder, "paper.public-text-source", "selected.md"))
      .toBe(`offline first: ${online}`);
    await expect
      .poll(() => readPublicTextCopy(secondFolder, "paper.public-text-source", "selected.md"))
      .toBe(`${online}: offline second`);
    await fixture.peer.restart();
    // Both hosts must reconnect and exchange the installed source's offline edits before checking the editors.
    await Promise.all(
      [first, second].map((device) =>
        expect
          .poll(async () => (await device.client.account.projectSyncStatus(project.id)).state, { timeout: 30_000 })
          .toBe("synced"),
      ),
    );
    const merged = `offline first: ${online}: offline second`;
    await expect.poll(left.readText).toBe(merged);
    await expect.poll(right.readText).toBe(merged);
    for (const folder of [firstFolder, secondFolder])
      await expect.poll(() => readPublicTextCopy(folder, "paper.public-text-source", "selected.md")).toBe(merged);

    await left.context.close();
    await stopProcess(first.host.child);
    children.delete(first.host.child);
    expect(first.host.child.exitCode !== null || first.host.child.signalCode !== null).toBe(true);
    const stopped = `${merged}: while home stopped`;
    await right.editor.fill(stopped);
    await expect.poll(() => readPublicTextCopy(secondFolder, "paper.public-text-source", "selected.md")).toBe(stopped);
    await expect.poll(async () => (await second.client.account.projectSyncStatus(project.id)).state).toBe("synced");
    first = await start("first-home");
    // A restarted host also performs an initial download. Use the same allowance as cold enrollment.
    await expect
      .poll(async () => (await first.client.account.projectSyncStatus(project.id)).state, { timeout: 30_000 })
      .toBe("synced");
    left = await open(first, stopped, nativeFirst);
    await expect.poll(left.readText).toBe(stopped);
    await expect.poll(() => readPublicTextCopy(firstFolder, "paper.public-text-source", "selected.md")).toBe(stopped);

    await appendAgentText(first.client, project.id, ": agent");
    const finalText = `${stopped}: agent`;
    // Restored hosts and retained editors reconcile the agent's projected update asynchronously.
    await expect.poll(left.readText, { timeout: 15_000 }).toBe(finalText);
    await expect.poll(right.readText, { timeout: 15_000 }).toBe(finalText);
    for (const folder of [firstFolder, secondFolder])
      await expect
        .poll(() => readPublicTextCopy(folder, "paper.public-text-source", "selected.md"), { timeout: 15_000 })
        .toBe(finalText);

    for (const folder of [firstFolder, secondFolder]) {
      expect(readPublicTextCopy(folder, "paper.public-text-source", "private.md")).toBe("Source owner private text");
      expect(readPublicTextCopy(folder, "ink.public-text-editor", "own.md")).toBe("Editor source");
    }
    const contents = await fixture.peer.inspect();
    const documents = new Map(contents.documents);
    const payloads = [...documents.values()].flatMap((document) => [
      ...(document.payload ? [Buffer.from(document.payload, "base64")] : []),
      ...document.updates.map((update) => Buffer.from(String(update.payload), "base64")),
    ]);
    expect(payloads.length).toBeGreaterThan(0);
    for (const bytes of [...payloads, ...contents.blobs.map((value) => Buffer.from(value, "base64"))])
      expect(Buffer.from(bytes).toString("latin1")).not.toContain("public-two-host-secret");
    const space = await createSyncSpace({ projectId: project.id, spaceOwner: null, keys: [packagedProjectKey] });
    const streamId = await space.documentId(JSON.stringify(["paper.public-text-source", "record-stream-v2"]));
    const stream = uniqueDocument(documents, streamId);
    expect(stream?.updates.length).toBeGreaterThan(0);
    for (const update of stream!.updates) {
      const envelope = { updateId: String(update.updateId), payload: String(update.payload) };
      await openUpdate(space, streamId, envelope);
    }
    const native = await readEncryptedPublicText(space, contents);
    expect(native.text).toBe(finalText);
    expect(native.updates.length).toBeGreaterThan(0);
    const wrongSpace = await createSyncSpace({
      projectId: project.id,
      spaceOwner: null,
      keys: [{ generation: 1, secret: "C".repeat(43) }],
    });
    const sample = native.updates[0]!;
    await expect(openUpdate(wrongSpace, native.documentId, sample)).rejects.toThrow();
  });
}
