import type { ChildProcess } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { gunzipSync, gzipSync } from "node:zlib";
import { createTextEditingClient } from "@pstdio/sdk/extensions";
import { createSyncSpace, openState, openSummary, sealState } from "pst-sync/encryption";

import { folderProjectInput } from "../helpers/folder-project";
import { stopPendingTestProcesses } from "../scripts/pending-test-processes";
import { test as base, expect } from "../scripts/playwright-test";
import {
  acceptanceOwner,
  type CloudAcceptanceDevice,
  createCloudAcceptanceFixture,
  signInCloudAcceptanceDevice,
} from "./packaged-cloud-acceptance.fixture";
import { withCloudReplacementWitness } from "./packaged-cloud-replacement-witness";
import { buildBinary } from "./packaged-helpers";
import { stopProcess } from "./packaged-serve-helpers";
import { uniqueDocument } from "./packaged-sync-document-key.fixture";
import { packagedProjectKey } from "./packaged-sync-project-key.fixture";

interface Resources {
  root: string;
  children: Set<ChildProcess>;
  fixture?: Awaited<ReturnType<typeof createCloudAcceptanceFixture>>;
  projectId?: string;
  closeEditors: (() => Promise<void>)[];
}
const test = base.extend<{ resources: Resources }>({
  // biome-ignore lint/correctness/noEmptyPattern: Playwright inspects fixture dependency patterns.
  resources: async ({}, use, testInfo) => {
    const resources: Resources = {
      root: realpathSync(mkdtempSync(join(tmpdir(), "pstdio-cloud-acceptance-"))),
      children: new Set(),
      closeEditors: [],
    };
    const failures: unknown[] = [];
    try {
      await use(resources);
    } catch (error) {
      failures.push(error);
    }
    if (resources.fixture) {
      try {
        await testInfo.attach("cloud-acceptance-diagnostics", {
          body: JSON.stringify(await resources.fixture.diagnostics(resources.projectId), null, 2),
          contentType: "application/json",
        });
      } catch (error) {
        failures.push(error);
      }
    }
    // Preserve the scenario failure as well as failures from every cleanup owner.
    for (const close of resources.closeEditors) await close().catch((error) => failures.push(error));
    await stopPendingTestProcesses().catch((error) => failures.push(error));
    const cleanup = await Promise.allSettled([
      ...[...resources.children].map(stopProcess),
      resources.fixture?.peer.close(),
    ]);
    for (const result of cleanup) if (result.status === "rejected") failures.push(result.reason);
    try {
      rmSync(resources.root, { recursive: true, force: true });
    } catch (error) {
      failures.push(error);
    }
    if (failures.length) throw new AggregateError(failures, "Cloud acceptance scenario or cleanup failed");
  },
});
test.beforeAll(() => {
  buildBinary();
});

// Relay reconnect backoff can reach 30 seconds during this deliberate offline interval.
// Observe completion beyond that backoff; every convergence assertion remains required.
const cloudCompletion = expect.configure({ timeout: 45_000 });
const synced = (device: CloudAcceptanceDevice, projectId: string, completion = cloudCompletion) =>
  completion
    .poll(() => device.client.account.projectSyncStatus(projectId), {
      message: `${device.name}: waiting for Cloud sync`,
      // Keep observing within the existing deadline after the relay reconnects;
      // exponential polling can otherwise stop almost a second before it expires.
      intervals: [100],
    })
    .toMatchObject({ state: "synced" });
// Choosing a folder starts background tool setup. Query its workspace before asking
// the runtime catalog for commands so discovery cannot race default adoption.
const waitForProjectTools = (device: CloudAcceptanceDevice, projectId: string, shorthand: string) =>
  cloudCompletion
    .poll(async () => {
      const workspace = await device.client.workspaces.getByShorthand(projectId, shorthand);
      const params = workspace.provider_params_json;
      if (workspace.setupError) throw new Error(`${device.name} reported a workspace setup error`);
      if (params.toolSetupPending) return false;
      if (params.toolSetupError || params.toolProvisionError)
        throw new Error(`${device.name} reported a tool setup error`);
      return true;
    })
    .toBe(true);

// Setup completion is independent of tool activation. Wait for the command the scenario uses.
const waitForAcceptanceTool = (device: CloudAcceptanceDevice, projectId: string) =>
  cloudCompletion
    .poll(async () => (await device.client.extensions.listCommands(projectId)).commands.map(({ id }) => id))
    .toContain(`${acceptanceOwner}.command.commit`);
const read = <T>(device: CloudAcceptanceDevice, projectId: string) =>
  device.command<T>(projectId, acceptanceOwner, "read-acceptance");
const noteCopy = (device: CloudAcceptanceDevice, noteId: string) => {
  const path = join(device.folder, ".pstdio/extension-storage/pstdio.notes/documents", noteId, "content.md");
  return existsSync(path) ? readFileSync(path, "utf8") : undefined;
};
const setup = async (resources: Resources, extensions?: string[]) => {
  const fixture = await createCloudAcceptanceFixture(resources.root, resources.children, { extensions });
  resources.fixture = fixture;
  const starting = await Promise.allSettled(["first", "second", "third"].map(fixture.start));
  const failedStarts = starting.flatMap((result) => (result.status === "rejected" ? [result.reason] : []));
  if (failedStarts.length) throw new AggregateError(failedStarts, "Could not start all three acceptance devices");
  const devices = starting.map((result) => (result as PromiseFulfilledResult<CloudAcceptanceDevice>).value);
  const [first, second, third] = devices as [CloudAcceptanceDevice, CloudAcceptanceDevice, CloudAcceptanceDevice];
  expect(new Set(devices.map((device) => device.home)).size).toBe(3);
  expect(new Set(devices.map((device) => device.host.child.pid)).size).toBe(3);
  expect(new Set(devices.map((device) => device.environmentId)).size).toBe(3);
  const project = await first.client.projects.create(
    folderProjectInput({ name: "phase-one-secret-project" }, first.folder),
  );
  resources.projectId = project.id;
  expect(project.extensionWarnings ?? [], "first device installs every acceptance extension").toEqual([]);
  await first.command(project.id, acceptanceOwner, "seed-acceptance");
  await signInCloudAcceptanceDevice(first, fixture.peer.origin);
  await first.client.account.syncProject(project.id);
  await synced(first, project.id);
  const enrollment = await Promise.allSettled(
    [second, third].map(async (device) => {
      let step = "sign in";
      const started = Date.now();
      try {
        await signInCloudAcceptanceDevice(device, fixture.peer.origin);
        step = "discover project";
        await expect
          .poll(async () => (await device.client.projects.query()).items.map((row) => row.id))
          .toContain(project.id);
        step = "choose folder";
        const workspace = await device.client.projects.chooseFolder(project.id, { path: device.folder, clone: false });
        // A new folder still needs the project download. Start the activation wait
        // after that sync and keep the final convergence check after activation.
        step = "download project";
        await synced(device, project.id);
        step = "finish background tool setup";
        await waitForProjectTools(device, project.id, workspace.workspace_shorthand);
        step = "activate acceptance tool";
        await waitForAcceptanceTool(device, project.id);
        step = "sync project";
        await synced(device, project.id);
      } catch (cause) {
        throw new Error(`${device.name} could not ${step} after ${Date.now() - started} ms of enrollment`, { cause });
      }
    }),
  );
  const failedEnrollment = enrollment.flatMap((result) => (result.status === "rejected" ? [result.reason] : []));
  // The hosted execution report retains only the outer message when a later shard replaces the trace.
  if (failedEnrollment.length) {
    const details = failedEnrollment.map((error) => error.message).join(", ");
    throw new AggregateError(failedEnrollment, `Could not enroll all acceptance devices. ${details}`);
  }
  expect((await first.client.account.devices()).map((device) => device.id).sort()).toEqual(
    devices.map((device) => device.environmentId).sort(),
  );
  return { fixture, first, second, third, devices, projectId: project.id };
};
const openNote = async (resources: Resources, device: CloudAcceptanceDevice, projectId: string, noteId: string) => {
  const connection = await device.client.textEditing.connect({
    projectId,
    scope: {
      kind: "agent",
      target: { fileRendererId: "pstdio.notes.view.note-editor", resource: { type: "note", id: noteId } },
    },
  });
  const guest = connection.guest();
  resources.closeEditors.push(() => guest.close());
  const editing = createTextEditingClient(guest.host);
  const grant = await editing.current();
  expect(grant).toBeDefined();
  const session = await editing.open({ grant: grant! });
  resources.closeEditors.unshift(() => session.close());
  // Empty Notes headers end at the closing delimiter; this scenario first inserts two body-separating newlines.
  const bodyStart = session.getSnapshot().text.length + 2;
  return {
    text: () => session.getSnapshot().text.toString(),
    async insert(value: string, prepend = false) {
      session.transact((text) => text.insert(prepend ? bodyStart : text.length, value));
      await session.flush();
      await session.project();
    },
  };
};
const assertBlind = async (fixture: Awaited<ReturnType<typeof createCloudAcceptanceFixture>>, markers: string[]) => {
  const contents = await fixture.peer.inspect();
  const bytes = contents.documents.flatMap(([, document]) => [
    ...(document.payload ? [Buffer.from(document.payload, "base64")] : []),
    ...document.updates.map((update) => Buffer.from(update.payload, "base64")),
  ]);
  bytes.push(
    ...contents.retainedStates.map((state) => Buffer.from(state.payload, "base64")),
    ...contents.blobs.map((blob) => Buffer.from(blob, "base64")),
  );
  expect(bytes.length).toBeGreaterThan(0);
  for (const marker of markers) {
    expect(JSON.stringify(contents)).not.toContain(marker);
    for (const payload of bytes) expect(payload.toString("latin1")).not.toContain(marker);
  }
};

// Preparation scenario: a controlled account is not evidence of real Google or deployed service acceptance.
test("three independent packaged devices keep extension content, offline collaboration, atomic saves and local re-enable edits", async ({
  resources,
}) => {
  const { fixture, first, second, third, devices, projectId } = await setup(resources);
  const note = await first.command<{ id: string }>(projectId, "pstdio.notes", "notes.create", {
    title: "phase-one-secret-note",
  });
  const html = "<title>phase-one-secret-artifact</title><p>phase-one-secret-file-bytes</p>";
  writeFileSync(join(first.folder, "phase-one-secret-file.html"), html);
  const artifact = await first.command<{ url: string }>(projectId, "pstdio.artifacts", "publish", {
    file_path: "phase-one-secret-file.html",
  });
  const ticket = await first.command<{ id: string }>(projectId, "pstdio.planner", "create-ticket", {
    content: "# phase-one-secret-ticket\n\nBefore",
  });
  for (const device of devices) await synced(device, projectId);
  const editors = [await test.step("open first Notes editor", () => openNote(resources, first, projectId, note.id))];
  const initial = `${editors[0]!.text()}\n\n`;
  await editors[0]!.insert("\n\nfirst\nlast");
  // Binding publishes the source pointer and standalone text separately. Project status can
  // precede that download; verify actual text projection before admitting a receiver's editor.
  for (const device of [second, third]) {
    await expect
      .poll(() => noteCopy(device, note.id), { message: `${device.name}: Notes source downloaded` })
      .toBe(`${initial}first\nlast`);
    editors.push(
      await test.step(`open ${device.name} Notes editor`, () => openNote(resources, device, projectId, note.id)),
    );
  }
  for (const editor of editors) await expect.poll(editor.text).toBe(`${initial}first\nlast`);

  await fixture.peer.stop();
  for (const device of devices)
    await expect.poll(async () => (await device.client.account.projectSyncStatus(projectId)).state).toBe("offline");
  await editors[0]!.insert("offline left: ", true);
  await editors[1]!.insert(": offline right");
  await first.command(projectId, acceptanceOwner, "edit-acceptance", { side: "left" });
  await second.command(projectId, acceptanceOwner, "edit-acceptance", { side: "right" });
  const migrations = await Promise.all(
    [first, second].map((device) => device.command(projectId, acceptanceOwner, "migrate-acceptance")),
  );
  expect(migrations[0]).toEqual(migrations[1]);
  await Promise.all([first, second].map((device) => device.command(projectId, acceptanceOwner, "move-acceptance")));
  const allocations = await Promise.all(
    [first, second].map((device) =>
      device.command<{ id: string; shorthand: string }>(projectId, acceptanceOwner, "allocate"),
    ),
  );
  expect(allocations[0]!.id).not.toBe(allocations[1]!.id);
  expect(allocations[0]!.shorthand).toBe(allocations[1]!.shorthand);
  await third.command(projectId, "pstdio.planner", "update-ticket", {
    id: ticket.id,
    content: "# phase-one-secret-ticket\n\nEdited offline by third",
  });
  // Files and the record referring to their staged asset must survive the offline grace interval.
  const asset = await first.command(projectId, acceptanceOwner, "stage", {
    operationId: "offline-asset",
    content: "phase-one-secret-asset-bytes",
  });
  await first.command(projectId, acceptanceOwner, "commit", {
    group: {
      operationId: "offline-asset-reference",
      edits:
        process.env.E2E_SQLITE === "1"
          ? [{ id: "offline-asset", kind: "entry", replace: { name: "phase-one-secret-asset-name", $asset: asset } }]
          : [{ recordId: "offline-asset", replace: "phase-one-secret-asset-name", asset }],
    },
  });
  await fixture.peer.restart();
  for (const device of devices) await synced(device, projectId);
  for (const editor of editors)
    await expect.poll(editor.text).toBe(`${initial}offline left: first\nlast: offline right`);
  for (const device of devices) {
    await expect
      .poll(() => device.command(projectId, "pstdio.artifacts", "read", { url: artifact.url }))
      .toMatchObject({ html });
    await expect
      .poll(() => device.command(projectId, "pstdio.planner", "get-ticket", { id: ticket.id }))
      .toMatchObject({ content: "# phase-one-secret-ticket\n\nEdited offline by third" });
    await expect
      .poll(() => read(device, projectId))
      .toMatchObject({
        shape: {
          value: {
            title: "Left title",
            status: "right",
            nested: { left: 2, right: 2 },
            body: "FIRST\nLAST",
          },
        },
      });
    const rows = await read<{
      cards: { recordId: string; value: { position: string } }[];
      migrated: unknown[];
      shape: { value: { items: unknown } };
    }>(device, projectId);
    expect([
      [
        { id: "a", title: "Edited A" },
        { id: "b", title: "B" },
      ],
      [
        { id: "a", title: "A" },
        { id: "b", title: "Edited B" },
      ],
    ]).toContainEqual(rows.shape.value.items);
    expect(rows.migrated).toHaveLength(2);
    expect(rows.cards.map((row) => row.recordId).sort()).toEqual(["card-a", "card-b", "card-c"]);
    expect(new Set(rows.cards.map((row) => row.value.position)).size).toBe(3);
    await expect.poll(() => read(device, projectId)).toEqual(await read(first, projectId));
    const identities = await Promise.all(
      allocations.map(({ id }) =>
        device.command<{ shorthand: string }>(projectId, acceptanceOwner, "identity", { id }),
      ),
    );
    expect(new Set(identities.map((identity) => identity.shorthand)).size).toBe(2);
    const aliases = await device.command<{ id: string }[]>(projectId, acceptanceOwner, "find-number", {
      shorthand: allocations[0]!.shorthand,
    });
    expect(aliases.map((row) => row.id).sort()).toEqual(allocations.map((row) => row.id).sort());
    expect(await device.command(projectId, acceptanceOwner, "read-acceptance-asset")).toBe(
      "phase-one-secret-asset-bytes",
    );
  }
  // Observe both receivers throughout a grouped save, using one public owner snapshot per observation.
  let observing = true;
  const observe = async (device: CloudAcceptanceDevice) => {
    const seen: unknown[][] = [];
    while (observing) {
      const { atomic } = await read<{ atomic: number[] }>(device, projectId);
      expect(atomic).toHaveLength(2);
      expect(atomic[0]).toBe(atomic[1]);
      seen.push(atomic);
    }
    return seen;
  };
  const observationFailures: unknown[] = [];
  const observations: unknown[][][] = [];
  const observers = [second, third].map((device) =>
    observe(device).then(
      (seen) => {
        observations.push(seen);
      },
      (error) => {
        observationFailures.push(error);
      },
    ),
  );
  try {
    await first.command(projectId, acceptanceOwner, "atomic-acceptance", { version: 1 });
    for (const device of devices)
      await expect.poll(async () => (await read<{ atomic: number[] }>(device, projectId)).atomic).toEqual([1, 1]);
  } catch (error) {
    observationFailures.push(error);
  } finally {
    observing = false;
    await Promise.all(observers);
  }
  if (observationFailures.length) throw new AggregateError(observationFailures, "Atomic save or observation failed");
  for (const snapshots of observations) expect(snapshots.length).toBeGreaterThan(0);
  await first.client.account.stopProjectSync(projectId);
  for (const device of [second, third])
    await device.client.projects.update(projectId, { name: "phase-one-secret-project-local" });
  for (const device of devices)
    await expect.poll(async () => (await device.client.account.projectSyncStatus(projectId)).state).toBe("local");
  await editors[0]!.insert("local first: ", true);
  await editors[1]!.insert(": local second");
  await first.client.account.syncProject(projectId);
  for (const device of [second, third])
    await device.client.projects.update(projectId, { name: "phase-one-secret-project" });
  for (const device of devices) await synced(device, projectId);
  for (const editor of editors)
    await expect
      .poll(editor.text)
      .toBe(`${initial}local first: offline left: first\nlast: offline right: local second`);
  for (const device of devices)
    await expect
      .poll(() => noteCopy(device, note.id))
      .toBe(`${initial}local first: offline left: first\nlast: offline right: local second`);
  await assertBlind(fixture, [
    "phase-one-secret-project",
    "phase-one-secret-note",
    "phase-one-secret-artifact",
    "phase-one-secret-file.html",
    "phase-one-secret-file-bytes",
    "phase-one-secret-ticket",
    "phase-one-secret-asset-name",
    "phase-one-secret-asset-bytes",
    "local first: offline left: first\nlast: offline right: local second",
    "Left title",
    "Edited A",
    "FIRST\nLAST",
  ]);
});

test("a packaged device catches up after eight trimmed replacements and a reset device receives repaired missing edits", async ({
  resources,
}) => {
  // Allow for eight serial replacements, the offline catch-up, and a fresh device reset.
  const pilot = process.env.E2E_SQLITE === "1";
  // Records deliberately staggers each of the nine compactions over a 30-second window.
  const compactionDelay = pilot ? 30_000 : 0;
  test.setTimeout(180_000 + 9 * compactionDelay);
  // This record-stream scenario uses the independent storage provider; application flows above
  // retain Notes, Artifacts and Planner. Keep unrelated tool installs out of its four cold devices.
  const { fixture, first, second, third, devices, projectId } = await setup(resources, []);
  const completion = expect.configure({ timeout: 10_000 });
  const compacted = expect.configure({ timeout: 10_000 + compactionDelay });
  const space = await createSyncSpace({ projectId, spaceOwner: null, keys: [packagedProjectKey] });
  const documentId = await space.documentId(
    pilot ? "records-v2" : JSON.stringify([acceptanceOwner, "record-stream-v2"]),
  );
  const entry = (id: string, value: string) =>
    pilot ? { id, kind: "entry", replace: { value } } : { recordId: id, replace: value };
  // The v2 transport compresses each group before counting durable tail bytes.
  const padding = pilot ? randomBytes(150_000).toString("base64") : "x".repeat(200_000);
  const payload = (round: string) => `phase-one-secret-${round}${padding}`;
  const group = (round: string) => Array.from({ length: 8 }, (_, index) => entry(`large-${index}`, payload(round)));
  // A real initial latest state, shared by all three devices before the third loses connectivity.
  await first.command(projectId, acceptanceOwner, "commit", {
    group: {
      operationId: "replacement-seed",
      edits: [entry("baseline", "b".repeat(100_000)), ...group("seed")],
    },
  });
  for (const device of devices) await synced(device, projectId, completion);
  await compacted
    .poll(async () => {
      const snapshot = await fixture.peer.captureSnapshot(documentId);
      return snapshot.lastSequence > 0 && snapshot.state.through === snapshot.lastSequence;
    })
    .toBe(true);
  const old = await fixture.peer.captureSnapshot(documentId);
  await fixture.peer.blockDevice(third.environmentId, true);
  await third.command(projectId, acceptanceOwner, "commit", {
    group: { operationId: "third-offline", edits: [entry("offline-kept", "phase-one-secret-offline")] },
  });
  let priorState = old.state.stateId;
  const replacements = new Set<string>();
  const began = Date.now();
  await withCloudReplacementWitness(async (witness) => {
    for (let index = 0; index < 8; index++) {
      await test.step(`latest-state replacement ${index + 1}/8`, async () => {
        await synced(first, projectId, completion);
        // Stage a complete local batch before transport resumes. Normal 128-edit checkpoints fold
        // historical payloads; the distinct prelude makes pending bytes exceed the current state.
        await fixture.peer.blockDevice(first.environmentId, true);
        const markers = await first.command<{ operationIds: string[] }>(
          projectId,
          acceptanceOwner,
          "advance-acceptance-revisions",
          { round: index },
        );
        expect(markers.operationIds).toHaveLength(126);
        expect(new Set(markers.operationIds).size).toBe(126);
        console.log(
          JSON.stringify({
            phase: "replacement-markers-complete",
            round: index,
            groups: markers.operationIds.length,
            elapsedMs: Date.now() - began,
          }),
        );
        // The previous receiver may download while the source stages offline. Finish that exact
        // round's readback before blocking the receiver or exposing the next large save.
        await witness.wait();
        await fixture.peer.blockDevice(second.environmentId, true);
        await first.command(projectId, acceptanceOwner, "commit", {
          group: { operationId: `replacement-prelude-${index}`, edits: group(`prelude-${index}`) },
        });
        // Preserve every original eight-record, 200000-byte-value grouped save.
        await first.command(projectId, acceptanceOwner, "commit", {
          group: { operationId: `replacement-${index}`, edits: group(String(index)) },
        });
        await fixture.peer.blockDevice(first.environmentId, false);
        await first.client.account.retryProjectSync(projectId);
        await compacted
          .poll(async () => {
            const snapshot = await fixture.peer.captureSnapshot(documentId);
            return snapshot.state.stateId !== priorState && snapshot.state.through === snapshot.lastSequence;
          })
          .toBe(true);
        const state = await fixture.peer.captureSnapshot(documentId);
        priorState = state.state.stateId;
        replacements.add(priorState);
        console.log(
          JSON.stringify({
            phase: "latest-state-replacement",
            round: index,
            stateId: priorState,
            through: state.state.through,
            elapsedMs: Date.now() - began,
          }),
        );
        await fixture.peer.trim(documentId);
        await fixture.peer.blockDevice(second.environmentId, false);
        witness.start(async () => {
          await second.client.account.retryProjectSync(projectId);
          await synced(second, projectId, completion);
          await completion
            .poll(() =>
              second.command<{ value: string }[]>(projectId, acceptanceOwner, "read-acceptance-records", {
                ids: ["large-7"],
              }),
            )
            .toMatchObject([{ value: payload(String(index)) }]);
        });
      });
    }
  });
  expect(replacements.size).toBe(8);
  await fixture.peer.blockDevice(third.environmentId, false);
  await third.client.account.retryProjectSync(projectId);
  for (const device of devices) await synced(device, projectId, completion);
  const offlineValue = async (device: CloudAcceptanceDevice) =>
    device.command<{ value: string }[]>(projectId, acceptanceOwner, "read-acceptance-records", {
      ids: ["offline-kept", "large-7"],
    });
  for (const device of devices)
    await completion
      .poll(() => offlineValue(device))
      .toMatchObject([{ value: "phase-one-secret-offline" }, { value: payload("7") }]);
  // Install an authenticated, incomplete earlier state. Copying old ciphertext under new headers is invalid.
  const current = await fixture.peer.captureSnapshot(documentId);
  const contents = await fixture.peer.inspect();
  const tail = uniqueDocument(contents.documents, documentId)!;
  const through = Math.max(current.state.through, ...tail.updates.map((update) => update.sequence));
  // The authenticated v2 summary and manifest also carry the sequence. Retain the old
  // device counters and pages to model omitted saves without introducing a position error.
  const atHead = (bytes: Uint8Array) =>
    pilot ? gzipSync(JSON.stringify({ ...JSON.parse(gunzipSync(bytes).toString()), upToSeq: through })) : bytes;
  await fixture.peer.installSnapshot(
    documentId,
    await sealState(space, documentId, {
      baseStateId: current.state.stateId,
      through,
      state: atHead(await openState(space, documentId, old.state, Buffer.from(old.payload, "base64"))),
      summary: atHead(await openSummary(space, documentId, old.state)),
      blobIds: old.blobIds,
    }),
  );
  // No new local save: existing devices must proactively republish the missing history.
  for (const device of devices) await synced(device, projectId, completion);
  await stopProcess(third.host.child);
  resources.children.delete(third.host.child);
  rmSync(third.home, { recursive: true, force: true });
  rmSync(third.folder, { recursive: true, force: true });
  const reset = await fixture.start("third");
  expect(reset.environmentId).not.toBe(third.environmentId);
  await signInCloudAcceptanceDevice(reset, fixture.peer.origin);
  await completion
    .poll(async () => (await reset.client.projects.query()).items.map((row) => row.id))
    .toEqual([projectId]);
  const workspace = await reset.client.projects.chooseFolder(projectId, { path: reset.folder, clone: false });
  await waitForProjectTools(reset, projectId, workspace.workspace_shorthand);
  await waitForAcceptanceTool(reset, projectId);
  await synced(reset, projectId, completion);
  await completion
    .poll(() => offlineValue(reset))
    .toMatchObject([{ value: "phase-one-secret-offline" }, { value: payload("7") }]);
  expect(await read(reset, projectId)).toEqual(await read(second, projectId));
  await assertBlind(fixture, [
    "phase-one-secret-project",
    "phase-one-secret-offline",
    ...Array.from({ length: 8 }, (_, index) => `phase-one-secret-${index}`),
  ]);
});
