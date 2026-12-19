import { afterEach, expect, test } from "bun:test";
import * as childProcess from "node:child_process";
import { readProcesses } from "./worker-tree-rows";

const deadline = () => performance.now() + 1_000;
const fixtures: Bun.Subprocess[] = [];
afterEach(() => {
  for (const fixture of fixtures.splice(0)) fixture.kill("SIGKILL");
});

const psRow = (pid: number) => {
  const [parent, group, state] = childProcess
    .execFileSync("ps", ["-o", "ppid=,pgid=,stat=", "-p", String(pid)], { encoding: "utf8" })
    .trim()
    .split(/\s+/);
  return { parent: Number(parent), group: Number(group), state: state?.[0] };
};

test.skipIf(process.platform !== "darwin")("reads process identity without launching ps", async () => {
  const stopped = Bun.spawn(["sleep", "30"], { stdio: ["ignore", "ignore", "ignore"] });
  fixtures.push(stopped);
  process.kill(stopped.pid, "SIGSTOP");
  await Bun.sleep(50);
  const expected = psRow(stopped.pid);

  const [self, child] = await readProcesses(deadline(), [process.pid, stopped.pid]);
  expect(self).toMatchObject({ pid: process.pid, parent: process.ppid });
  expect(child).toMatchObject({ pid: stopped.pid, parent: process.pid, group: expected.group, state: "T" });
  // libproc start times have microseconds; `ps` only prints a date to the second.
  expect(child?.started).toMatch(/^\d+\.\d+$/);
});

test.skipIf(process.platform !== "darwin")("a full table read matches targeted reads", async () => {
  const sleeper = Bun.spawn(["sleep", "30"], { stdio: ["ignore", "ignore", "ignore"] });
  fixtures.push(sleeper);
  const [targeted] = await readProcesses(deadline(), [sleeper.pid]);
  const table = await readProcesses(deadline());
  expect(table.length).toBeGreaterThan(1);
  expect(table.find((row) => row.pid === sleeper.pid)).toEqual(targeted);
  expect(table.find((row) => row.pid === process.pid)?.state).toMatch(/^[RS]/);
});

test.skipIf(process.platform !== "darwin")("leaves out processes that have exited", async () => {
  const exited = Bun.spawn(["true"]);
  await exited.exited;
  expect(await readProcesses(deadline(), [exited.pid])).toEqual([]);
});
