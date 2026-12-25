import { expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setImmediate } from "node:timers/promises";
import { type NativeEvidenceScope, nativeAuthorityId } from "./binding";
import { NativeEvidenceFiles } from "./evidence-files";

const scope: NativeEvidenceScope = {
  localAuthorityId: nativeAuthorityId("home", "exact-project-space", "device"),
  field: {
    projectId: "project",
    spaceKey: "exact-project-space",
    ownerId: "example",
    itemId: "example:item",
    kind: "example/item",
    path: "/body",
    lifetime: "source-lifetime",
  },
};

test("preparation evidence pins retain roots through cancellation and physical close until their owner releases", async () => {
  const root = await mkdtemp(join(tmpdir(), "native-pins-"));
  const files = new NativeEvidenceFiles(root);
  const pins = files as NativeEvidenceFiles & { pinSync: NativeEvidenceFiles["leaseSync"] };
  const leases: { release(): void }[] = [];
  try {
    const prepared = await files.prepare(scope, "basis", Buffer.from("accepted basis"));
    leases.push(prepared);
    const controller = new AbortController();
    const pin = pins.pinSync(scope, prepared.ref, controller.signal);
    leases.push(pin);
    prepared.release();
    expect(Buffer.from(pin.read()).toString()).toBe("accepted basis");
    controller.abort(new Error("ordinary cancelled preparation"));
    expect(() => pin.read()).toThrow("ordinary cancelled preparation");
    expect(await files.reconcile(scope, async () => ({ complete: true, references: new Map() }))).toEqual({
      complete: true,
      removed: 0,
    });
    pin.release();
    expect(await files.reconcile(scope, async () => ({ complete: true, references: new Map() }))).toEqual({
      complete: true,
      removed: 1,
    });
    const next = await files.prepare(scope, "basis", Buffer.from("next accepted basis"));
    leases.push(next);
    const closingPin = pins.pinSync(scope, next.ref);
    leases.push(closingPin);
    next.release();
    let closed = false;
    const closing = files.close().then(() => {
      closed = true;
    });
    await setImmediate();
    expect(closed).toBe(false);
    closingPin.release();
    await closing;
    expect(closed).toBe(true);
  } finally {
    for (const lease of leases) lease.release();
    await files.close();
    await rm(root, { force: true, recursive: true });
  }
});
