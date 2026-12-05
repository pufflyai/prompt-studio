import { type CommandContext, defineCommand, params } from "@pstdio/sdk/extensions";
import { attemptId, selectedAttemptId } from "../data/attempt-identity";
import { recordSubmittedMerge } from "../data/attempt-merges";
import { readTicketAttempts } from "../data/attempt-queries";
import { readRetiredWorkspaceIds } from "../data/attempt-retirement";
import { attemptSelectionsCollection } from "../data/attempt-storage";
import type { AttemptRecord, AttemptRevision } from "../data/attempt-types";
import { findTicket } from "../data/resolve";
import { readTicketDependencyClosure } from "../data/ticket-dependency-reads";
import type { Ticket } from "../data/types";
import { withWriteGuard } from "../data/write-guard";

type GitContext = Pick<CommandContext, "process">;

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

// Old revision heads may no longer exist locally; they then deliver nothing.
const reaches = async (ctx: GitContext, path: string, ancestor: string, descendant: string) =>
  (await ctx.process.run({ command: ["git", "-C", path, "merge-base", "--is-ancestor", ancestor, descendant] }))
    .exitCode === 0;

const isAncestor = async (ctx: GitContext, path: string, ancestor: string, descendant: string) => {
  const result = await ctx.process.run({
    command: ["git", "-C", path, "merge-base", "--is-ancestor", ancestor, descendant],
  });
  if (result.exitCode === 0) return true;
  if (result.exitCode === 1) return false;
  throw new Error(result.stderr.trim() || "Could not compare delivery commits.");
};

const readSubmittedAttempt = async (ctx: CommandContext, ticketId: string) => {
  const attempts = (await readTicketAttempts(ctx.storage, [ticketId])).filter(
    (attempt) => attempt.ticketId === ticketId && attempt.revisions.length,
  );
  const [selection, retired] = await Promise.all([
    attemptSelectionsCollection(ctx.storage).get(ticketId),
    readRetiredWorkspaceIds(ctx.storage, attempts.map(attemptId)),
  ]);
  const candidates = attempts.filter(
    (attempt) =>
      !retired.has(attemptId(attempt)) && (!selection || attemptId(attempt) === selectedAttemptId(selection)),
  );
  if (candidates.length === 0) throw new Error("The ticket has no submitted revision to deliver.");
  if (candidates.length > 1) throw new Error("The ticket has several submitted attempts. Select one first.");
  return candidates[0]!;
};

// The delivered revision can carry prerequisite code, either stacked below its base or merged in by
// update-stack. Record every prerequisite whose current submission it delivers, and refuse base
// commits that no submitted revision accounts for.
const readDeliveredPrerequisites = async (
  ctx: CommandContext,
  path: string,
  ticket: Ticket,
  submitted: AttemptRevision,
  mainline: string,
) => {
  const { tickets } = await readTicketDependencyClosure(ctx, ticket.id, ticket);
  const delivered: AttemptRecord[] = [];
  const submittedHeads: string[] = [];
  for (const prerequisite of tickets) {
    if (prerequisite.id === ticket.id) continue;
    const attempt = await readSubmittedAttempt(ctx, prerequisite.id).catch(() => null);
    if (!attempt) continue;
    for (const revision of attempt.revisions)
      if (await reaches(ctx, path, revision.headSha, submitted.headSha)) submittedHeads.push(revision.headSha);
    const latest = attempt.revisions.at(-1)!.headSha;
    if ((await reaches(ctx, path, latest, submitted.headSha)) && !(await reaches(ctx, path, latest, mainline)))
      delivered.push(attempt);
  }
  const unaccounted = await git(ctx, path, [
    "rev-list",
    "--max-count=1",
    submitted.baseSha,
    "--not",
    mainline,
    ...submittedHeads,
  ]);
  if (unaccounted)
    throw new Error(
      `${ticket.shorthand} was submitted on ${submitted.baseSha}, which contains commits that are neither on the target nor in a prerequisite's submitted revision.`,
    );
  return delivered;
};

// Merging the submitted revision into the target must give exactly the merged tree. Moved lines,
// binary content and edits made while resolving the merge all change the tree.
const verifyDeliveredTree = async (ctx: GitContext, path: string, head: string, mainline: string, merge: string) => {
  const replayed = await ctx.process.run({
    command: ["git", "-C", path, "merge-tree", "--write-tree", mainline, head],
  });
  if (replayed.exitCode > 1) throw new Error(replayed.stderr.trim() || "Could not replay the submitted changes.");
  const merged = await git(ctx, path, ["rev-parse", `${merge}^{tree}`]);
  if (replayed.exitCode === 1 || replayed.stdout.trim().split("\n")[0] !== merged)
    throw new Error(
      "The delivered changes differ from the submitted revision. Submit the rebased revision for review instead.",
    );
};

const deliveryParams = {
  ticket: params.text({ label: "Ticket", required: true }),
  rebasedSha: params.text({ label: "Rebased revision", required: true }),
  mergeSha: params.text({ label: "Merge commit", required: true }),
  target: params.text({ label: "Target branch", required: true }),
};

export const recordDeliveryCommand = defineCommand({
  id: "record-delivery",
  title: "Record local delivery",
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
    const { workspaceId } = await readSubmittedAttempt(ctx, ticket.id);
    return withWriteGuard(ctx, `attempt:${workspaceId}`, async () => {
      const home = await ctx.workspaces.getDefault();
      if (!home?.root_path) throw new Error("The project has no Git folder.");
      const path = home.root_path;
      const target = await resolveTargetBranch(ctx, path, input.target);
      const rebased = await resolveCommit(ctx, path, input.rebasedSha, "rebased revision");
      const merge = await resolveCommit(ctx, path, input.mergeSha, "merge commit");
      if (!(await isAncestor(ctx, path, merge, target)))
        throw new Error(`The merge commit is not reachable from the target ${input.target}.`);
      const [, mainline, ...merged] = (await git(ctx, path, ["rev-list", "--parents", "-n", "1", merge])).split(" ");
      if (!mainline || !merged.includes(rebased) || (await isAncestor(ctx, path, rebased, mainline)))
        throw new Error(
          "The merge commit does not merge the rebased revision into the target. Merge the rebased branch with git merge --no-ff and pass that merge commit.",
        );
      // Re-read inside the guard: a revision submitted meanwhile must not be recorded as delivered.
      const attempt = await readSubmittedAttempt(ctx, ticket.id);
      if (attempt.workspaceId !== workspaceId) throw new Error("The ticket's submitted attempt changed. Try again.");
      const submitted = attempt.revisions.at(-1)!;
      await verifyDeliveredTree(ctx, path, submitted.headSha, mainline, merge);
      const chain = [attempt, ...(await readDeliveredPrerequisites(ctx, path, ticket, submitted, mainline))];
      for (const attempt of chain)
        await recordSubmittedMerge(ctx, attempt, merge, {
          rebasedSha: rebased,
          target: input.target,
          targetSha: target,
          local: true,
        });
      return {
        ticket: ticket.shorthand,
        workspaceId,
        submittedSha: submitted.headSha,
        rebasedSha: rebased,
        mergeSha: merge,
        deliveredTickets: chain.map((attempt) => attempt.ticketShorthand),
      };
    });
  },
});
