import { expect } from "@playwright/test";
import { test } from "../testing/packaged-fixture";
import {
  createPackagedHome,
  disposePackagedApp,
  launchPackagedApp,
  removePackagedHome,
  runPackagedCli,
  waitForDescriptor,
} from "./packaged-app-helpers";

// Temporary diagnostic. Isolate native activation and renderer startup with an already-serving runtime.
test("reopens the same desktop profile with an existing local runtime and records startup boundaries", async () => {
  const home = createPackagedHome();
  const env = { PSTDIO_DEFAULT_EXTENSIONS: "[]" };
  try {
    expect(await runPackagedCli(home, ["serve"], env)).toMatchObject({ exitCode: 0 });
    const owner = await waitForDescriptor(home);
    const first = await launchPackagedApp(home, env);
    await disposePackagedApp(first);
    const app = await launchPackagedApp(home, env);
    try {
      const activated = Date.now() - app.startedAt;
      expect(app.runtime.pid).toBe(owner.pid);
      const navigation = await app.page.evaluate(() => {
        const nav = performance.getEntriesByType("navigation")[0] as PerformanceNavigationTiming;
        return {
          origin: performance.timeOrigin,
          response: nav.responseEnd,
          dom: nav.domContentLoadedEventEnd,
          paints: performance.getEntriesByType("paint").map((e) => [e.name, e.startTime]),
          scriptCount: performance.getEntriesByType("resource").filter((e) => e.name.endsWith(".js")).length,
        };
      });
      console.log(
        "PS1514-NATIVE",
        JSON.stringify({
          ...navigation,
          start: app.startedAt,
          origin: navigation.origin - app.startedAt,
          visible: app.readyInMs,
          activated,
          afterVisible: activated - app.readyInMs,
        }),
      );
    } finally {
      await disposePackagedApp(app);
    }
  } finally {
    await removePackagedHome(home);
  }
});
