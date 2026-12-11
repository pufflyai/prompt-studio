import { describe, expect, test } from "bun:test";
import { createMemoryAutomationRuns, deterministicAutomationRunId } from "./memory-automation-runs";

const runInput = (key = "retry-key") => ({
  projectId: "project-a",
  principalId: "token:principal-a",
  tokenId: "token-a",
  commandId: "example.command.create",
  idempotencyKey: key,
  inputHash: "input-hash",
  inputJson: { commandId: "example.command.create", input: { params: { count: 2 } } },
});

describe("in-memory automation runs", () => {
  test("refuses excess active work until a retained slot can be evicted", async () => {
    const registry = createMemoryAutomationRuns({ maxRuns: 1 });
    const first = await registry.createRun(runInput("active"));
    await expect(registry.createRun(runInput("next"))).rejects.toMatchObject({
      status: 429,
      code: "automation_capacity_exceeded",
    });
    await registry.transitionRun(first.run.id, { status: "cancelled" });
    expect(await registry.createRun(runInput("next"))).toMatchObject({ created: true });
    expect(await registry.getRunById(first.run.id)).toBeNull();
  });
  test("derives stable, isolated run IDs and returns the admitted input on retry", async () => {
    const registry = createMemoryAutomationRuns();
    const input = runInput();
    const first = await registry.createRun(input);
    expect(first.created).toBe(true);
    expect(first.run.id).toBe(deterministicAutomationRunId(input));
    expect(await registry.createRun({ ...input, inputHash: "changed" })).toMatchObject({
      created: false,
      run: { input_hash: input.inputHash },
    });
    expect(deterministicAutomationRunId({ ...input, projectId: "project-b" })).not.toBe(first.run.id);
    expect(deterministicAutomationRunId({ ...input, commandId: "different" })).not.toBe(first.run.id);
    expect(deterministicAutomationRunId({ ...input, principalId: "other" })).not.toBe(first.run.id);
    expect(await createMemoryAutomationRuns().getRunById(first.run.id)).toBeNull();
  });

  test("keeps lifecycle results and ordered events while preventing terminal transitions", async () => {
    const registry = createMemoryAutomationRuns();
    const { run } = await registry.createRun(runInput());
    expect(await registry.claimQueuedRun(run.id)).toMatchObject({ status: "running" });
    expect(await registry.claimQueuedRun(run.id)).toBeNull();
    await registry.transitionRun(run.id, { status: "succeeded", result: { id: "derived-effect" } });
    expect(await registry.transitionRun(run.id, { status: "cancelled" })).toBeNull();
    expect(await registry.getRun("project-a", run.id)).toMatchObject({
      status: "succeeded",
      result_json: { id: "derived-effect" },
    });
    const events = await registry.listRunEvents(run.id);
    expect(events.map((event) => event.type)).toEqual(["queued", "running", "succeeded"]);
    expect(await registry.listRunEvents(run.id, events[0]!.cursor)).toEqual(events.slice(1));
    expect(await registry.getRun("other-project", run.id)).toBeNull();
  });

  test("evicts the oldest terminal results at 1000 runs and expires them at 24 hours", async () => {
    let now = Date.parse("2026-12-10T10:00:00.000Z");
    const registry = createMemoryAutomationRuns({ now: () => now });
    let oldest = "";
    let newest = "";
    for (let index = 0; index <= 1000; index++) {
      const { run } = await registry.createRun(runInput(`key-${index}`));
      if (index === 0) oldest = run.id;
      newest = run.id;
      await registry.transitionRun(run.id, { status: "succeeded" });
      now++;
    }
    expect(await registry.getRunById(oldest)).toBeNull();
    expect(await registry.getRunById(newest)).not.toBeNull();
    now += 24 * 60 * 60 * 1000;
    expect(await registry.getRunById(newest)).toBeNull();
  });

  test("rate counting survives result eviction and excludes expired minutes", async () => {
    let now = Date.now();
    const registry = createMemoryAutomationRuns({ now: () => now, maxRuns: 1 });
    const first = await registry.createRun(runInput("first"));
    await registry.transitionRun(first.run.id, { status: "succeeded" });
    await registry.createRun(runInput("second"));
    const scope = {
      principalId: "token:principal-a",
      projectId: "project-a",
      since: new Date(now - 60_000).toISOString(),
    };
    expect(await registry.countRecentRuns(scope)).toBe(2);
    now += 60_001;
    expect(await registry.countRecentRuns({ ...scope, since: new Date(now - 60_000).toISOString() })).toBe(0);
  });
});
