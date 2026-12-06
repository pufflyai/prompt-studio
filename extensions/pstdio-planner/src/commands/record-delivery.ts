import { type CommandContext, defineCommand, l10n, params } from "@pstdio/sdk/extensions";
import { attemptId, selectedAttemptId } from "../data/attempt-identity";
import { recordSubmittedMerge } from "../data/attempt-merges";
import { readTicketAttempts, readWorkspaceEvents } from "../data/attempt-queries";
import { readRetiredWorkspaceIds } from "../data/attempt-retirement";
import { attemptSelectionsCollection } from "../data/attempt-storage";
import type { AttemptRecord, TicketAttemptSelection } from "../data/attempt-types";
import { findTicket } from "../data/resolve";
import { readTicketDependencyClosure } from "../data/ticket-dependency-reads";
import { inBatches } from "../data/ticket-selection";
import type { Ticket } from "../data/types";
import { withWriteGuard } from "../data/write-guard";

type GitContext = Pick<CommandContext, "process">;

const latest = (attempt: AttemptRecord) => attempt.revisions.at(-1)!;
const firstLine = (output: string) => output.trim().split("\n")[0];

const git = async (ctx: GitContext, path: string, args: string[]) => {
  const result = await ctx.process.run({ command: ["git", "-C", path, ...args] });
  if (result.exitCode !== 0) throw new Error(result.stderr.trim() || `git ${args[0]} failed.`);
  return result.stdout.trim();
};

const resolveCommit = async (ctx: GitContext, path: string, ref: string, label: string) =>
  git(ctx, path, ["rev-parse", "--verify", "--end-of-options", `${ref}^{commit}`]).catch((cause) => {
    throw new Error(`The ${label} ${ref} is not a commit in the project repository.`, { cause });
  });

const resolveTargetBranch = async (ctx: GitContext, path: string, name: string) => {
  for (const ref of [`refs/heads/${name}`, `refs/remotes/${name}`]) {
    const result = await ctx.process.run({
      command: ["git", "-C", path, "rev-parse", "--verify", "--quiet", "--end-of-options", `${ref}^{commit}`],
    });
    if (result.exitCode === 0) return result.stdout.trim();
  }
  throw new Error(`The target branch ${name} does not exist in the project repository.`);
};

// A commit missing from this repository is not contained anywhere.
const reaches = async (ctx: GitContext, path: string, ancestor: string, descendant: string) =>
  (await ctx.process.run({ command: ["git", "-C", path, "merge-base", "--is-ancestor", ancestor, descendant] }))
    .exitCode === 0;

// Several attempts per ticket are possible; readiness uses the selected one, or every unretired one.
const readSubmittedAttempts = async (ctx: CommandContext, ticketIds: string[]) => {
  const attempts = (await readTicketAttempts(ctx.storage, ticketIds)).filter((attempt) => attempt.revisions.length);
  const selections: TicketAttemptSelection[] = [];
  await inBatches(ticketIds, async (id) => {
    const selection = await attemptSelectionsCollection(ctx.storage).get(id);
    if (selection) selections.push(selection);
  });
  const retired = await readRetiredWorkspaceIds(ctx.storage, attempts.map(attemptId));
  return attempts.filter((attempt) => {
    const selection = selections.find((value) => value.ticketId === attempt.ticketId);
    return !retired.has(attemptId(attempt)) && (!selection || attemptId(attempt) === selectedAttemptId(selection));
  });
};

const readDeliveredAttempt = async (ctx: CommandContext, ticketId: string) => {
  const candidates = await readSubmittedAttempts(ctx, [ticketId]);
  if (candidates.length === 0) throw new Error("The ticket has no submitted revision to deliver.");
  if (candidates.length > 1) throw new Error("The ticket has several submitted attempts. Select one first.");
  return candidates[0]!;
};

// Readiness treats a head as integrated when it, or a merge recorded for it, is on the target.
const integratedCheck = async (ctx: CommandContext, path: string, attempts: AttemptRecord[], mainline: string) => {
  const events = await readWorkspaceEvents(ctx.storage, attempts.map(attemptId), "attempt_merged");
  return async (head: string) => {
    if (await reaches(ctx, path, head, mainline)) return true;
    for (const event of events)
      if (event.metadata.headSha === head && event.commitSha && (await reaches(ctx, path, event.commitSha, mainline)))
        return true;
    return false;
  };
};

// The ticket's revision may sit on prerequisite revisions that are not on the target yet, directly or
// through Planner's combined dependency commit. Those are delivered by the same merge; a superseded or
// unrelated base is not replayed.
const readDeliveredStack = async (
  ctx: CommandContext,
  path: string,
  ticket: Ticket,
  attempt: AttemptRecord,
  mainline: string,
) => {
  const { tickets } = await readTicketDependencyClosure(ctx, ticket.id, ticket);
  const prerequisites = (
    await readSubmittedAttempts(
      ctx,
      tickets.filter(({ id }) => id !== ticket.id).map(({ id }) => id),
    )
  ).filter((candidate) => candidate.ticketId !== ticket.id);
  const integrated = await integratedCheck(ctx, path, [attempt, ...prerequisites], mainline);
  const stack = [attempt];
  const bases = [latest(attempt).baseSha];
  const seen = new Set<string>();
  // Each combined dependency commit adds one prerequisite, so the closure bounds how many it can nest.
  let combined = prerequisites.length;
  for (const base of bases) {
    if (seen.has(base) || (await integrated(base))) continue;
    seen.add(base);
    const below = prerequisites.find((candidate) => latest(candidate).headSha === base && !stack.includes(candidate));
    if (below) {
      stack.push(below);
      bases.push(latest(below).baseSha);
      continue;
    }
    if (combined-- <= 0) continue;
    const [, ...parents] = (await git(ctx, path, ["rev-list", "--parents", "-n", "1", base])).split(" ");
    if (parents.length > 1) bases.push(...parents);
  }
  // update-stack merges other prerequisites into a submitted revision. Its patch then carries them.
  const carried: AttemptRecord[] = [];
  for (const candidate of prerequisites) {
    const head = latest(candidate).headSha;
    if (stack.includes(candidate) || (await integrated(head))) continue;
    for (const revision of stack.map(latest))
      if ((await reaches(ctx, path, head, revision.headSha)) && !(await reaches(ctx, path, head, revision.baseSha))) {
        carried.push(candidate);
        break;
      }
  }
  return { stack, carried };
};

// The rebased revision is the evidence the record keeps. Merging it into the target must give the
// merged tree exactly, so it carries the submitted changes and nothing else.
const mergesUnchanged = async (ctx: GitContext, path: string, mainline: string, rebased: string, merge: string) => {
  const merged = await ctx.process.run({
    command: ["git", "-C", path, "merge-tree", "--write-tree", mainline, rebased],
  });
  if (merged.exitCode > 1) throw new Error(merged.stderr.trim() || "Could not merge the rebased revision.");
  return merged.exitCode === 0 && firstLine(merged.stdout) === (await git(ctx, path, ["rev-parse", `${merge}^{tree}`]));
};

// Discovery order is not dependency order: a combined base can reach a shared prerequisite before
// another one stacked on it. Replay each revision after every collected revision it is built on.
const replayOrder = async (ctx: GitContext, path: string, stack: AttemptRecord[]) => {
  const below = new Map<AttemptRecord, AttemptRecord[]>();
  for (const attempt of stack) {
    const others: AttemptRecord[] = [];
    for (const other of stack)
      if (other !== attempt && (await reaches(ctx, path, latest(other).headSha, latest(attempt).baseSha)))
        others.push(other);
    below.set(attempt, others);
  }
  const pending = stack.toReversed();
  const order: AttemptRecord[] = [];
  while (pending.length) {
    const ready = pending.findIndex((attempt) => below.get(attempt)!.every((other) => order.includes(other)));
    order.push(...pending.splice(Math.max(ready, 0), 1));
  }
  return order;
};

// Applying each submitted patch (base..head) to the target in dependency order must give exactly the
// merged tree. Moved lines, binary content, superseded code and merge-time edits all change it.
// Returns the revision whose patch no longer applies, or whether the final tree matches.
const verifyDeliveredTree = async (
  ctx: GitContext,
  path: string,
  stack: AttemptRecord[],
  mainline: string,
  merge: string,
) => {
  const ordered = await replayOrder(ctx, path, stack);
  let onto = mainline;
  let tree = "";
  for (const [index, attempt] of ordered.entries()) {
    const revision = latest(attempt);
    const replayed = await ctx.process.run({
      command: [
        "git",
        "-C",
        path,
        "merge-tree",
        "--write-tree",
        "--merge-base",
        revision.baseSha,
        onto,
        revision.headSha,
      ],
    });
    if (replayed.exitCode > 1) throw new Error(replayed.stderr.trim() || "Could not replay the submitted changes.");
    if (replayed.exitCode === 1) return attempt;
    tree = firstLine(replayed.stdout)!;
    if (index < ordered.length - 1)
      onto = await git(ctx, path, [
        "-c",
        "user.name=Planner",
        "-c",
        "user.email=planner@example.invalid",
        "commit-tree",
        tree,
        "-p",
        onto,
        "-m",
        "Replay submitted revision",
      ]);
  }
  return tree === (await git(ctx, path, ["rev-parse", `${merge}^{tree}`]));
};

const requireDelivered = (verified: AttemptRecord | boolean, attempt: AttemptRecord) => {
  if (typeof verified === "object" && verified !== attempt)
    throw new Error(
      `The submitted changes of prerequisite ${verified.ticketShorthand} do not apply to the target. If it was merged earlier, record its delivery first; otherwise submit the rebased revision for review.`,
    );
  // Replaying the whole patch at once can conflict where a commit-by-commit rebase did not, for
  // example after a heavy edit followed by a rename. Planner cannot prove that delivery either way.
  if (verified === attempt)
    throw new Error(
      "The submitted changes do not replay cleanly onto the target as one patch. Submit the rebased revision for review instead.",
    );
  if (verified !== true)
    throw new Error(
      "The delivered changes differ from the submitted revisions. Submit the rebased revision for review instead.",
    );
};

const deliveryParams = {
  ticket: params.text({ label: l10n("commands.recordDelivery.ticket", "Ticket"), required: true }),
  rebasedSha: params.text({ label: l10n("commands.recordDelivery.rebasedSha", "Rebased revision"), required: true }),
  mergeSha: params.text({ label: l10n("commands.recordDelivery.mergeSha", "Merge commit"), required: true }),
  target: params.text({ label: l10n("commands.recordDelivery.target", "Target branch"), required: true }),
};

export const recordDeliveryCommand = defineCommand({
  id: "record-delivery",
  title: l10n("commands.recordDelivery.title", "Record local delivery"),
  cli: {
    description: "Record that a ticket's submitted revision was rebased and merged into the target without a PR.",
  },
  mutating: true,
  params: deliveryParams,
  async run(ctx, input) {
    if (ctx.source === "schedule" || ctx.source === "automation" || ctx.source === "event")
      throw new Error("Automation cannot record a delivery.");
    const ticket = await findTicket(ctx, input.ticket);
    if (!ticket) throw new Error(`Unknown ticket "${input.ticket}"`);
    const { workspaceId } = await readDeliveredAttempt(ctx, ticket.id);
    return withWriteGuard(ctx, `attempt:${workspaceId}`, async () => {
      const home = await ctx.workspaces.getDefault();
      if (!home?.root_path) throw new Error("The project has no Git folder.");
      const path = home.root_path;
      const target = await resolveTargetBranch(ctx, path, input.target);
      const rebased = await resolveCommit(ctx, path, input.rebasedSha, "rebased revision");
      const merge = await resolveCommit(ctx, path, input.mergeSha, "merge commit");
      if (!(await reaches(ctx, path, merge, target)))
        throw new Error(`The merge commit is not reachable from the target ${input.target}.`);
      const [, mainline, ...merged] = (await git(ctx, path, ["rev-list", "--parents", "-n", "1", merge])).split(" ");
      if (!mainline || !merged.includes(rebased) || (await reaches(ctx, path, rebased, mainline)))
        throw new Error(
          "The merge commit does not merge the rebased revision into the target. Merge the rebased branch with git merge --no-ff and pass that merge commit.",
        );
      // Re-read inside the guard: a revision submitted meanwhile must not be recorded as delivered.
      const attempt = await readDeliveredAttempt(ctx, ticket.id);
      if (attempt.workspaceId !== workspaceId) throw new Error("The ticket's submitted attempt changed. Try again.");
      const { stack, carried } = await readDeliveredStack(ctx, path, ticket, attempt, mainline);
      requireDelivered(await verifyDeliveredTree(ctx, path, stack, mainline, merge), attempt);
      if (!(await mergesUnchanged(ctx, path, mainline, rebased, merge)))
        throw new Error(
          "The rebased revision does not carry exactly the submitted changes. Pass the rebased branch head that the merge brought in.",
        );
      // Like a plain merge, delivering a revision delivers the prerequisite history it is built on, even
      // where the ticket's reviewed changes rework that prerequisite's code.
      const delivered = [attempt, ...stack.slice(1), ...carried];
      await recordSubmittedMerge(ctx, attempt, merge, { rebasedSha: rebased });
      for (const prerequisite of delivered.slice(1)) await recordSubmittedMerge(ctx, prerequisite, merge);
      return {
        ticket: ticket.shorthand,
        workspaceId,
        submittedSha: latest(attempt).headSha,
        rebasedSha: rebased,
        mergeSha: merge,
        deliveredTickets: delivered.map((value) => value.ticketShorthand),
      };
    });
  },
});
