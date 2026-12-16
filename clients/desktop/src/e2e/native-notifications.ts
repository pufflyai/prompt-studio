import { type ElectronApplication, expect, type Page, test } from "@playwright/test";
import { initialNotificationSettings } from "pstdio-api-contracts";

export const expectNativeNotifications = (app: ElectronApplication, page: Page) =>
  test.step("sends one native alert and accepts a click once in the owning workbench", async () => {
    await page.evaluate(() =>
      (globalThis as unknown as Window).promptStudioDesktop.setProjectTabs({ projectIds: ["second", "first"] }),
    );
    // Exercise the real sandbox bridge and policy without presenting OS banners in CI.
    await app.evaluate(({ Notification }) => {
      const shown: Electron.Notification[] = [];
      Object.assign(globalThis, { shown });
      Notification.isSupported = () => {
        if (!Reflect.get(globalThis, "enabled")) throw new Error("Probed before opt-in");
        return true;
      };
      Notification.prototype.show = function () {
        shown.push(this);
      };
    });
    const before = await page.evaluate(() =>
      (globalThis as unknown as Window).promptStudioDesktop.notifications.read(),
    );
    expect(before.settings).toBeNull();
    await app.evaluate(() => {
      Reflect.set(globalThis, "enabled", true);
    });
    const result = await page.evaluate(
      async (settings) => {
        const bridge = (globalThis as unknown as Window).promptStudioDesktop.notifications;
        const signal = { kind: "success" as const, sessionId: "s", projectId: "first", id: "turn" };
        await bridge.submit(signal, false);
        const before = await bridge.read();
        await bridge.save(settings);
        await bridge.submit({ ...signal, id: "closed", projectId: "closed" }, false);
        await bridge.submit(signal, false);
        await bridge.submit(signal, false);
        return { before: before.settings, after: (await bridge.read()).settings };
      },
      { ...initialNotificationSettings(), mode: "always" as const },
    );
    expect(result.before).toBeNull();
    expect(result.after?.mode).toBe("always");
    const shown = await app.evaluate(() => {
      const { shown } = globalThis as unknown as { shown: Electron.Notification[] };
      return shown.map((n) => [n.title, n.silent]);
    });
    expect(shown).toEqual([
      ["Test notification", true],
      ["Agent finished", true],
    ]);
    const clicked = page
      .evaluate(async () => {
        const bridge = (globalThis as unknown as Window).promptStudioDesktop.notifications;
        return new Promise<boolean[]>((resolve) => {
          const off = bridge.onOpen(async (signal, token) => {
            off();
            resolve([signal.id === "turn", await bridge.activate(token), await bridge.activate(token)]);
          });
          document.body.dataset.clickReady = "yes";
        });
      })
      .catch(() => []);
    await page.locator('[data-click-ready="yes"]').waitFor({ state: "attached" });
    await app.evaluate(() => {
      (globalThis as unknown as { shown: Electron.Notification[] }).shown[1]!.emit("click");
    });
    expect(await clicked).toEqual([true, true, false]);
  });
