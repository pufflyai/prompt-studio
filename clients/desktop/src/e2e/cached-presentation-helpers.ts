import { type ElectronApplication, expect, type Page, test } from "@playwright/test";
import { waitForLifecyclePage, waitForWorkbenchPage } from "./desktop-pages";
import { watchWorkbenchPage } from "./desktop-workbench-readiness";

export const expectCachedPresentation = (app: ElectronApplication, lifecycle: Page, origin: string) => {
  return test.step("reveals cached presentation without declaring runtime readiness", async () => {
    const watcher = watchWorkbenchPage(lifecycle, origin);
    try {
      const early = await watcher.ready;
      await early.evaluate(async () => {
        const cached = document.createElement("p");
        cached.textContent = "Previous view content";
        document.body.append(cached);
        await (globalThis as unknown as Window).promptStudioDesktop.showCachedPresentation();
      });
      expect(
        await app.evaluate(({ BrowserWindow }) =>
          BrowserWindow.getAllWindows()[0]?.contentView.children.some((view) => view.getVisible()),
        ),
      ).toBe(true);
      expect(
        await early.evaluate(() => (globalThis as unknown as Window).promptStudioDesktop.getStartupState()),
      ).toMatchObject({ kind: "starting" });
    } finally {
      watcher.stop();
    }
  });
};

export const saveDisplayCache = async (page: Page) => {
  await page.evaluate(async () => {
    const opening = indexedDB.open("desktop-display-persistence", 1);
    opening.onupgradeneeded = () => opening.result.createObjectStore("values");
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      opening.onsuccess = () => resolve(opening.result);
      opening.onerror = () => reject(opening.error);
    });
    const transaction = db.transaction("values", "readwrite");
    transaction.objectStore("values").put("Previous useful view", "snapshot");
    await new Promise<void>((resolve, reject) => {
      transaction.oncomplete = () => resolve();
      transaction.onerror = () => reject(transaction.error);
    });
    db.close();
  });
};

export const expectDisplayCacheAfterRestart = async (launch: () => Promise<ElectronApplication>, origin: string) => {
  const restarted = await launch();
  try {
    const lifecycle = await waitForLifecyclePage(restarted.context());
    const restored = await waitForWorkbenchPage(lifecycle, origin);
    expect(
      await restored.evaluate(async () => {
        const opening = indexedDB.open("desktop-display-persistence", 1);
        const db = await new Promise<IDBDatabase>((resolve, reject) => {
          opening.onsuccess = () => resolve(opening.result);
          opening.onerror = () => reject(opening.error);
        });
        try {
          const read = db.transaction("values", "readonly").objectStore("values").get("snapshot");
          return await new Promise<unknown>((resolve, reject) => {
            read.onsuccess = () => resolve(read.result);
            read.onerror = () => reject(read.error);
          });
        } finally {
          db.close();
        }
      }),
    ).toBe("Previous useful view");
  } finally {
    await restarted.close();
  }
};
