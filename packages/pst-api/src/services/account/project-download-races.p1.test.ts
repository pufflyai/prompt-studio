import { expect, test } from "bun:test";
import { createDownloadSourcesFixture, until } from "./project-download-sources.fixture";

test("Download does not cancel an Activity pass that recovered while authority was being checked", async () => {
  let admitted = false;
  const release = Promise.withResolvers<void>();
  const fixture = await createDownloadSourcesFixture({
    afterStatus: async () => {
      admitted = true;
      await release.promise;
    },
  });
  try {
    await fixture.host.deps.accountService.refresh();
    expect(await until(async () => Boolean((await fixture.activity.status()).error))).toBe(true);
    expect((await fixture.download()).status).toBe(202);
    expect(await until(() => admitted)).toBe(true);
    fixture.traffic.activity.error = undefined;
    expect(await until(() => fixture.traffic.activity.holding)).toBe(true);
    const reads = fixture.traffic.activity.reads;
    release.resolve();
    expect(await until(() => fixture.selections === 1)).toBe(true);
    expect(fixture.traffic.activity.cancelled).toBe(0);
    expect(fixture.traffic.activity.reads).toBe(reads);
    expect(await fixture.canDownload()).toBe(false);
    expect((await fixture.download()).status).toBe(202);
    expect(fixture.selections).toBe(1);
    for (const source of Object.values(fixture.traffic)) {
      source.hold = false;
      source.finish.resolve();
    }
    expect(await until(async () => (await fixture.activity.status()).downloaded)).toBe(true);
    expect(await until(fixture.canDownload)).toBe(true);
    expect(fixture.traffic.activity.cancelled).toBe(0);
  } finally {
    release.resolve();
    await fixture.close();
  }
});

test("Download retains a reconnecting Activity pass even while its old failure is still visible", async () => {
  const fixture = await createDownloadSourcesFixture({ afterStatus: async () => {} });
  try {
    await fixture.host.deps.accountService.refresh();
    expect(await until(async () => Boolean((await fixture.activity.status()).error))).toBe(true);
    fixture.traffic.activity.error = undefined;
    fixture.live.reconnect();
    expect(await until(() => fixture.traffic.activity.holding)).toBe(true);
    expect(await fixture.activity.status()).toMatchObject({
      busy: true,
      error: "Cloud source failed; retry scheduled",
    });
    const reads = fixture.traffic.activity.reads;
    const cancelled = fixture.traffic.activity.cancelled;
    expect((await fixture.download()).status).toBe(202);
    expect(await until(() => fixture.selections === 1)).toBe(true);
    expect(fixture.traffic.activity.cancelled).toBe(cancelled);
    expect(fixture.traffic.activity.reads).toBe(reads);
    expect(await fixture.canDownload()).toBe(false);
    for (const source of Object.values(fixture.traffic)) {
      source.hold = false;
      source.finish.resolve();
    }
    expect(await until(fixture.canDownload)).toBe(true);
    expect(await fixture.activity.status()).toMatchObject({ downloaded: true, error: undefined });
  } finally {
    await fixture.close();
  }
});
