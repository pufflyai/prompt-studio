import { createHmac } from "node:crypto";
import { type ElectronApplication, expect, type Page, test } from "@playwright/test";
import { desktopProofInput, initialNotificationSettings } from "pstdio-api-contracts";

export const expectNativeNotifications = (app: ElectronApplication, page: Page, token: string) =>
  test.step("sends one native alert and accepts a click once in the owning workbench", async () => {
    await page.evaluate(() =>
      (globalThis as unknown as Window).promptStudioDesktop.setProjectTabs({ projectIds: ["second", "first"] }),
    );
    // Exercise the real sandbox bridge and policy without presenting OS banners in CI.
    await app.evaluate(({ Notification }) => {
      const shown: Electron.Notification[] = [];
      Object.assign(globalThis, { shown });
      Notification.isSupported = () => true;
      Notification.prototype.show = function () {
        shown.push(this);
      };
    });
    const before = await page.evaluate(() =>
      (globalThis as unknown as Window).promptStudioDesktop.notifications.read(),
    );
    expect(before.settings).toEqual(initialNotificationSettings());
    // The test runtime signs events outside the sandbox, as the API host does.
    const signed = (projectId: string, id = "turn") => {
      const issuedAt = Date.now();
      const signal = { kind: "success" as const, sessionId: "s", projectId, id };
      const mac = createHmac("sha256", token).update(desktopProofInput(signal, issuedAt)).digest("hex");
      return { ...signal, proof: { issuedAt, mac } };
    };
    const result = await page.evaluate(
      async ({ settings, signal, closed, switched }) => {
        const bridge = (globalThis as unknown as Window).promptStudioDesktop.notifications;
        await bridge.submit(signal, () => false);
        const before = await bridge.read();
        await bridge.save(settings, before.settings);
        await bridge.test();
        await bridge.submit(closed, () => false);
        // The project closes while main is validating the event. Visibility
        // must be sampled after that check, when the target is no longer live.
        let open = true;
        const pending = bridge.submit(switched, () => (open ? false : undefined));
        open = false;
        await pending;
        await bridge.submit({ ...signal, id: "unsigned", proof: undefined }, () => false);
        await bridge.submit({ ...signal, id: "changed", kind: "failure" }, () => false);
        await bridge.submit(signal, () => false);
        await bridge.submit(signal, () => false);
        return { before: before.settings, after: (await bridge.read()).settings };
      },
      {
        settings: { ...initialNotificationSettings(), mode: "always" as const },
        signal: signed("first"),
        closed: signed("closed"),
        switched: signed("first", "switched"),
      },
    );
    expect(result.before).toEqual(initialNotificationSettings());
    expect(result.after?.mode).toBe("always");
    const shown = await app.evaluate(() => {
      const { shown } = globalThis as unknown as { shown: Electron.Notification[] };
      return shown.map((n) => [n.title, n.silent]);
    });
    expect(shown).toEqual([
      ["Agent finished", true],
      ["Test notification", true],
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
      (globalThis as unknown as { shown: Electron.Notification[] }).shown[0]!.emit("click");
    });
    expect(await clicked).toEqual([true, true, false]);

    const read = () => page.evaluate(() => (globalThis as unknown as Window).promptStudioDesktop.notifications.read());
    await app.evaluate(() => {
      (globalThis as unknown as { shown: Electron.Notification[] }).shown[1]!.emit("failed", {}, "Denied");
    });
    expect((await read()).blocked).toBe(true);
    await page.evaluate(() => (globalThis as unknown as Window).promptStudioDesktop.notifications.test());
    await app.evaluate(() => {
      (globalThis as unknown as { shown: Electron.Notification[] }).shown[2]!.emit("show");
    });
    expect((await read()).blocked).toBe(false);
  });
