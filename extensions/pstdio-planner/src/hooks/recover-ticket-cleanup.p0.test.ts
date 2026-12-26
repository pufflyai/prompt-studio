import { expect, test } from "bun:test";
import { queuedRun } from "../commands/archive-context.fixture";
import { makeCommandContext } from "../commands/command-context.fixture";
import { recoverTicketCleanupHook, resumeTicketCleanupCommand } from "../commands/delete-ticket";
import { plannerStorage } from "../data/planner-storage.fixture";
import { cleanupEdit } from "../data/ticket-deletion";

test("a host restart sweeps 33 offline deletions within three admissions and retains one retry", async () => {
  const storage = plannerStorage();
  const ctx = makeCommandContext({ storage, params: {} });
  const tickets = Array.from({ length: 33 }, (_, i) => `ticket-${i}`);
  const edits = await Promise.all(tickets.map((ticket) => cleanupEdit(ctx, ticket, ticket, ticket)));
  await storage.records.commit({ operationId: storage.records.ids.create(), edits });
  const checked = new Set<string>();
  storage.records.deletion = async (id) => {
    if (tickets.includes(id)) checked.add(id);
    return "pending";
  };
  const opened = () =>
    recoverTicketCleanupHook.run(
      { ...ctx, eventId: recoverTicketCleanupHook.event.id, deliveryId: "open" },
      { projectId: ctx.projectId },
    );
  ctx.automation.enqueue = async () => {
    throw new Error("Queue unavailable");
  };
  await opened();
  const jobs: Parameters<typeof resumeTicketCleanupCommand.run>[1][] = [];
  ctx.automation.enqueue = async ({ command, input, notBefore }) => {
    if (jobs.length >= 3) throw new Error("Admission limit exceeded");
    expect(command).toEqual(resumeTicketCleanupCommand.ref);
    if (jobs.length) expect(Date.parse(notBefore!)).toBeGreaterThan(Date.now() + 59_000);
    jobs.push(input.params!);
    return queuedRun();
  };
  await opened();
  expect(jobs).toEqual([{}]);
  await resumeTicketCleanupCommand.run(ctx, jobs[0]!);
  expect(checked.size).toBe(32);
  expect(jobs).toHaveLength(2);
  expect(jobs[1]?.after).toBeString();
  await resumeTicketCleanupCommand.run(ctx, jobs[1]!);
  expect([...checked].sort()).toEqual(tickets.sort());
  expect(jobs).toHaveLength(3);
  expect(jobs[2]).toEqual({});
});
