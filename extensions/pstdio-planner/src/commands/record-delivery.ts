import { type CommandContext, defineCommand, params } from "@pstdio/sdk/extensions";
import { attemptId, selectedAttemptId } from "../data/attempt-identity";
import { recordSubmittedMerge } from "../data/attempt-merges";
import { readTicketAttempts } from "../data/attempt-queries";
import { readRetiredWorkspaceIds } from "../data/attempt-retirement";
import { attemptSelectionsCollection } from "../data/attempt-storage";
import { findTicket } from "../data/resolve";
import { withWriteGuard } from "../data/write-guard";

type GitContext = Pick<CommandContext, "process">;

const git = async (ctx: GitContext, path: string, args: string[]) => {
  const result = await ctx.process.run({ command: ["git", "-C", path, ...args] });
  if (result.exitCode !== 0) throw new Error(result.stderr.trim() || `git ${args[0]} failed.`);
  return result.stdout;
};

const resolveCommit = async (ctx: GitContext, path: string, ref: string, label: string) =>
  (
    await git(ctx, path, ["rev-parse", "--verify", "--end-of-options", `${ref}^{commit}`]).catch((cause) => {
      throw new Error(`The ${label} ${ref} is not a commit in the project repository.`, { cause });
    })
  ).trim();

const isAncestor = async (ctx: GitContext, path: string, ancestor: string, descendant: string) => {
  const result = await ctx.process.run({
    command: ["git", "-C", path, "merge-base", "--is-ancestor", ancestor, descendant],
  });
  if (result.exitCode === 0) return true;
  if (result.exitCode === 1) return false;
  throw new Error(result.stderr.trim() || "Could not compare delivery commits.");
};

// Rebasing moves hunks and context. Only the changed lines identify the reviewed patch.
// --text keeps binary content comparable instead of a bare "Binary files differ" line.
const changedLines = async (ctx: GitContext, path: string, base: string, head: string) =>
  (await git(ctx, path, ["diff", "--no-color", "--no-ext-diff", "--no-renames", "--text", "-U0", base, head]))
    .split("\n")
    .filter((line) => !line.startsWith("index "))
    .map((line) => (line.startsWith("@@") ? "@@" : line))
    .join("\n");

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
      // A revision submitted before the guard was taken must not be recorded as delivered.
      const attempt = await readSubmittedAttempt(ctx, ticket.id);
      if (attempt.workspaceId !== workspaceId) throw new Error("The ticket's submitted attempt changed. Try again.");
      const home = await ctx.workspaces.getDefault();
      if (!home?.root_path) throw new Error("The project has no Git folder.");
      const path = home.root_path;
      const submitted = attempt.revisions.at(-1)!;
      const target = await resolveCommit(ctx, path, input.target, "target");
      const rebased = await resolveCommit(ctx, path, input.rebasedSha, "rebased revision");
      const merge = await resolveCommit(ctx, path, input.mergeSha, "merge commit");
      if (!(await isAncestor(ctx, path, merge, target)))
        throw new Error(`The merge commit is not reachable from the target ${input.target}.`);
      const [, mainline, ...merged] = (await git(ctx, path, ["rev-list", "--parents", "-n", "1", merge]))
        .trim()
        .split(" ");
      const introduced =
        mainline !== undefined &&
        (await Promise.all(merged.map((parent) => isAncestor(ctx, path, rebased, parent)))).some(Boolean) &&
        !(await isAncestor(ctx, path, rebased, mainline));
      if (!introduced)
        throw new Error(
          "The merge commit does not merge the rebased revision into the target. Merge the rebased branch with git merge --no-ff and pass that merge commit.",
        );
      // Compare what the merge adds to the target, so edits made while resolving the merge are checked too.
      const [reviewed, delivered] = await Promise.all([
        changedLines(ctx, path, submitted.baseSha, submitted.headSha),
        changedLines(ctx, path, mainline!, merge),
      ]);
      if (reviewed !== delivered)
        throw new Error(
          "The delivered changes differ from the submitted revision. Submit the rebased revision for review instead.",
        );
      await recordSubmittedMerge(ctx, attempt, merge, {
        rebasedSha: rebased,
        target: input.target,
        targetSha: target,
        local: true,
      });
      return {
        ticket: ticket.shorthand,
        workspaceId: attempt.workspaceId,
        submittedSha: submitted.headSha,
        rebasedSha: rebased,
        mergeSha: merge,
      };
    });
  },
});
