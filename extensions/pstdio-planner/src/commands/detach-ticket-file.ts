import { defineCommand, params } from "@pstdio/sdk/extensions";
import { changeTicketFiles } from "../data/collections";
import { ticketFilesDir } from "../data/draft-storage";
import { requireTickets } from "../data/resolve";
import { readTicketImageCheckout, writeTicketImageCheckout } from "../data/ticket-image-checkout";
import { ticketImagePaths } from "../data/ticket-image-paths";
import { emitPlannerTicketsChanged } from "../events";

// `pst pstdio.planner detach-ticket-file`: remove one image attachment by the name that
// `list-ticket-files` shows, or by its attachment ID. Save never removes attachments, so this
// also drops the local copy and its checkout entry; otherwise the next save would upload it again.
export const detachTicketFileCliCommand = defineCommand({
  id: "detach-ticket-file",
  title: "Detach ticket file",
  cli: {
    examples: ["pstdio pstdio.planner detach-ticket-file --id PS-1 --file diagram.png"],
  },
  params: {
    id: params.text({ label: "Ticket shorthand or UUID", required: true }),
    file: params.text({ label: "Attachment name from list-ticket-files, or attachment ID", required: true }),
  },
  async run(ctx, input) {
    const tickets = await requireTickets(ctx, input.id);
    if (tickets.length > 1) throw new Error(`Ticket "${input.id}" is ambiguous. Use its UUID.`);
    const ticket = tickets[0]!;
    const projectFiles = ctx.projectFiles;
    const checkout = projectFiles ? await readTicketImageCheckout(projectFiles, ticket.shorthand) : {};
    const images = ticketImagePaths(ticket, checkout);
    let matches = images.filter(({ name, attachment }) => attachment.id === input.file || name === input.file);
    if (!matches.length) matches = images.filter(({ attachment }) => attachment.name === input.file);
    if (matches.length > 1) throw new Error(`Attachment name is ambiguous: ${input.file}. Use its ID.`);
    const match = matches[0];
    if (!match)
      throw new Error(
        `"${input.file}" is not an image attachment of ${ticket.shorthand}. Run list-ticket-files to see its files.`,
      );

    const { attachment, name } = match;
    await changeTicketFiles(ctx, ticket.id, async (stored) => ({
      ...stored,
      attachments: (stored.attachments ?? []).filter(({ id }) => id !== attachment.id),
      updatedAt: new Date().toISOString(),
    }));
    // Only checkout entries link a local file to this attachment. An unlinked file with the
    // same name is unsaved local work and stays.
    const current = projectFiles ? await readTicketImageCheckout(projectFiles, ticket.shorthand) : {};
    const linked = Object.keys(current).filter((path) => current[path] === attachment.id);
    if (projectFiles && linked.length) {
      for (const path of linked) {
        const file = `${ticketFilesDir(ticket.shorthand)}/${path}`;
        if (await projectFiles.exists(file)) await projectFiles.delete(file);
        delete current[path];
      }
      await writeTicketImageCheckout(projectFiles, ticket.shorthand, current);
    }
    await emitPlannerTicketsChanged(ctx, { ticketId: ticket.id });
    return { id: ticket.id, shorthand: ticket.shorthand, removed: { id: attachment.id, name } };
  },
});
