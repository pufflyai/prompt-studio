import { expect, test } from "bun:test";
import { createDownloadSourcesFixture, until } from "./project-download-sources.fixture";

for (const stored of [true, false])
  test(`Download repairs failed owners while healthy first passes finish (stored: ${stored})`, async () => {
    const fixture = await createDownloadSourcesFixture({ stored });
    const { host, traffic, core, activity, download, canDownload } = fixture;
    try {
      await host.deps.accountService.refresh();
      expect(await until(() => traffic.core.holding)).toBe(true);
      expect(await until(async () => Boolean((await activity.status()).error))).toBe(true);
      expect(await core.status()).toMatchObject({
        firstDownloaded: false,
        downloaded: false,
        busy: true,
        error: undefined,
      });
      expect(await activity.status()).toMatchObject({ error: "Cloud source failed; retry scheduled" });
      const failedReads = traffic.activity.reads;
      traffic.activity.error = undefined;
      expect((await download()).status).toBe(202);
      expect(await until(() => traffic.activity.holding)).toBe(true);
      expect(traffic.core.cancelled).toBe(0);
      expect(traffic.core.reads).toBe(1);
      expect(traffic.activity.reads).toBe(failedReads + 1);
      expect(await canDownload()).toBe(false);
      expect((await download()).status).toBe(202);
      expect({ core: traffic.core.reads, activity: traffic.activity.reads }).toEqual({
        core: 1,
        activity: failedReads + 1,
      });
      traffic.core.hold = false;
      traffic.core.finish.resolve();
      expect(
        await until(async () => {
          const status = await core.status();
          return status.firstDownloaded && status.downloaded && !status.busy;
        }),
      ).toBe(true);
      expect(await core.status()).toMatchObject({ downloaded: true, error: undefined });
      expect(traffic.core.cancelled).toBe(0);
      expect(await canDownload()).toBe(false);
      traffic.activity.hold = false;
      traffic.activity.finish.resolve();
      expect(await until(async () => (await activity.status()).downloaded)).toBe(true);
      expect(await until(canDownload)).toBe(true);
    } finally {
      await fixture.close();
    }
  });
