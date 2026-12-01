import assert from "node:assert/strict";
import { resolve } from "node:path";

interface QuarantineCase {
  runner: string;
  file: string;
  name: string;
  platforms: string[];
  arch?: string;
  failureMessageIncludes?: string[];
}

interface HarnessAvailability {
  id: string;
  result: { type: string; reason?: string };
}

export const assertHarnessAvailability = (states: HarnessAvailability[]) => {
  const unavailable = states.flatMap(({ id, result }) =>
    result.type === "INSTALLED" ? [] : [`${id}: ${result.reason ?? result.type}`],
  );
  assert.ok(unavailable.length === 0, unavailable.join("\n"));
};

export const verifyHarnessUpgradeSignals = async (input: string, output: string) => {
  const file = "packages/e2e/src/packaged/packaged-harness-smoke.ts";
  const runner = "packaged-harness-upgrade";
  const registry: QuarantineCase[] = await Bun.file(
    new URL("../../../../scripts/ci/test-quarantine.json", import.meta.url),
  ).json();
  const selected = registry.filter(
    (entry) =>
      entry.runner === runner &&
      entry.file === file &&
      entry.platforms.includes(process.platform) &&
      (!entry.arch || entry.arch === process.arch),
  );
  const results: { name: string; status: string; error?: string }[] = [];
  const errors: string[] = [];
  let availability: HarnessAvailability[] | undefined;
  try {
    const observations: {
      upgrades: { installName: string; canUpgrade: boolean; changed: boolean | null }[];
      availability: HarnessAvailability[];
    } = await Bun.file(input).json();
    const signals = observations.upgrades;
    availability = observations.availability;
    assert.deepEqual(signals.map(({ installName }) => installName).sort(), ["harness-claude-code", "harness-codex"]);
    for (const signal of signals) {
      const { installName, canUpgrade, changed } = signal;
      const name = `${installName} upgrade reports a source change`;
      const entry = selected.find((entry) => entry.name === name);
      assert.equal(typeof canUpgrade, "boolean");
      assert.equal(changed === null ? !canUpgrade : typeof changed === "boolean", true);
      try {
        // Preserve the original assertion and its original canUpgrade selection.
        if (canUpgrade) assert.ok(changed, `${installName} did not upgrade`);
        results.push({ name, status: "passed" });
      } catch (error) {
        if (
          !(error instanceof assert.AssertionError) ||
          !entry?.failureMessageIncludes?.length ||
          !entry.failureMessageIncludes.every((part) => error.message.includes(part))
        )
          throw error;
        results.push({ name, status: "quarantined-failure", error: error.message });
      }
    }
    assert.deepEqual(availability.map(({ id }) => id).sort(), [
      "pstdio.harness-claude-code.harness.claude-code",
      "pstdio.harness-codex.harness.codex",
    ]);
    assert.ok(availability.every(({ result }) => typeof result.type === "string" && result.type.length > 0));
    const name = "Codex and Claude Code are available on the first launch after upgrade";
    const entry = selected.find((entry) => entry.name === name);
    try {
      assertHarnessAvailability(availability);
      results.push({ name, status: "passed" });
    } catch (error) {
      if (
        !(error instanceof assert.AssertionError) ||
        !entry?.failureMessageIncludes?.length ||
        !entry.failureMessageIncludes.every((part) => error.message === part)
      )
        throw error;
      results.push({ name, status: "quarantined-failure", error: error.message });
    }
    assert.ok(
      selected.every((entry) => results.some(({ name }) => name === entry.name)),
      "Missing quarantine case",
    );
  } catch (error) {
    errors.push(String(error));
  }
  const report = {
    runner,
    platform: process.platform,
    arch: process.arch,
    retries: 0,
    executed: results.length,
    availability,
    quarantineIds: selected.map((entry) => `${entry.file}:${entry.name}`),
    results,
    errors,
    complete: results.length === 3 && errors.length === 0,
  };
  await Bun.write(output, JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report));
  assert.ok(report.complete, `Incomplete harness upgrade quarantine: ${errors.join("; ")}`);
};

if (import.meta.main) await verifyHarnessUpgradeSignals(resolve(process.argv[2]!), resolve(process.argv[3]!));
