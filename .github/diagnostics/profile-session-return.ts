import { strict as assert } from "node:assert";
import { expect } from "@playwright/test";
import type { ScenarioCapture } from "pstdio-benchmarks/writer";
import { suites } from "../../../benchmarks/src/suites";
import { afterPaint, desktopWorkload } from "./critical/desktop-lifecycle";
import { projectActions, request, seedProject, wait } from "./critical/desktop-project";
import { beginProfile } from "./critical/session-return-probes";
import { measureSessionReturn } from "./critical/session-return";

const source = process.env.BENCHMARK_SOURCE_SHA!;
const platform = `${process.platform}-${process.arch}`;
const suite = suites.find(({ id }) => id === "B4")!;
const [sample] = suite.sample({ root: process.cwd(), cacheDir: "", platform, sha: source }, suite.files);
Object.assign(process.env, sample.env);
const report = (name: string, value: unknown) => console.log(JSON.stringify({ name, source, platform, value }));
await desktopWorkload({ id: "B4", detail: report } as ScenarioCapture, async (context) => {
  report("setup", "starting first fixture");
  const first = await context.seed();
  report("setup", "starting second fixture");
  await seedProject(first.runtime, first.page, context.home, context.signal, "Second populated project");
  report("setup", "opening conversation");
  await projectActions(first.runtime, first.page, first.fixture).conversation();
  report("setup", "starting fixed replay");
  await request(first.runtime, `/sessions/${first.fixture.session.id}/follow-up`, {
    prompt: "Replay __fake_long_stream__",
  });
  await wait(
    async () => (await request(first.runtime, `/sessions/${first.fixture.session.id}`)).status === "completed",
    "fixed replay completion",
    context.signal,
  );
  await expect(first.page.getByText(/^Step 30\./).filter({ visible: true })).toBeVisible();
  await afterPaint(first.page);
  const endProfile = await beginProfile(first.page);
  let milliseconds: number | undefined;
  try {
    milliseconds = await measureSessionReturn(first.runtime, first.page, first.fixture);
  } finally {
    await endProfile(milliseconds);
  }
  report("session-return", { milliseconds, limit: 250, passed: milliseconds < 250, diagnostic: true });
  assert(milliseconds < 250, "Session return exceeded its 250 ms limit");
});
