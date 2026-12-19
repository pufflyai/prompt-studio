import { expect, test } from "bun:test";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { issuerFixture, issuerScope } from "./issuer.fixture";

test("fallback retirement removes interrupted secret files only after durable refs and leases leave", async () => {
  const fixture = await issuerFixture();
  const owner = fixture.open({ env: { PSTDIO_SECRET_STORE: "file" } });
  try {
    const lease = await owner.prepareAbsent(issuerScope);
    const ref = lease.ref;
    const final = join(fixture.root, "native-issuer-secrets", `${ref.secretRef}.secret`);
    const temporary = `${final}.${crypto.randomUUID()}.tmp`;
    const unrelated = `${final}.unowned.tmp`;
    // An ordinary private file left from the interval before the writer's atomic rename.
    await writeFile(temporary, await readFile(final), { mode: 0o600 });
    await writeFile(unrelated, "unrelated fixture", { mode: 0o600 });
    const capture = async () => ({
      complete: true,
      refs: new Set(fixture.store.staged("native-issuer-ref", ref.scopeId) ? [ref.secretRef] : []),
    });
    expect(await owner.reconcile(capture)).toEqual({ complete: true, removed: 0 });
    expect(await readFile(temporary)).toEqual(await readFile(final));
    await fixture.publish(ref);
    await owner.markPublished(lease);
    lease.release();
    expect(await owner.reconcile(capture)).toEqual({ complete: true, removed: 0 });
    expect(await readFile(temporary)).toEqual(await readFile(final));
    fixture.store.plan("commit", () => ({
      batch: { stagedRemove: [{ owner: "native-issuer-ref", operation: ref.scopeId }] },
      value: undefined,
    }));
    await fixture.store.durable();
    expect(await owner.reconcile(async () => ({ complete: false, refs: new Set() }))).toEqual({
      complete: false,
      removed: 0,
    });
    expect(await owner.reconcile(capture)).toEqual({ complete: true, removed: 1 });
    await expect(readFile(final)).rejects.toMatchObject({ code: "ENOENT" });
    await expect(readFile(temporary)).rejects.toMatchObject({ code: "ENOENT" });
    expect(await readFile(unrelated, "utf8")).toBe("unrelated fixture");
    const inventory = JSON.parse(await readFile(join(fixture.root, "native-issuer-inventory.json"), "utf8"));
    expect(inventory.entries).toEqual([]);
  } finally {
    await fixture.close();
  }
});
