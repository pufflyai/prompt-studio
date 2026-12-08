import { defineCommand, params } from "@pstdio/sdk/extensions";
import { changeTicketFiles } from "../data/collections";
import { requireTicketDraftFiles, ticketFilesDir } from "../data/draft-storage";
import { requireTickets } from "../data/resolve";
import { refreshTicketCheckout } from "../data/ticket-checkout";
import { readTicketImageCheckout, writeTicketImageCheckout } from "../data/ticket-image-checkout";
import { ticketImagePaths } from "../data/ticket-image-paths";
import { emitPlannerTicketsChanged } from "../events";

// `pst pstdio.planner detach-ticket-file`: remove one image attachment by the name that
// `list-ticket-files` shows, or by its attachment ID. Save never removes attachments, so this
// also drops the linked local copy and its checkout entry; otherwise the next save would upload it again.
export const detachTicketFileCliCommand = defineCommand({
  id: "detach-ticket-file",
  title: "Detach ticket file",
  cli: {
    examples: ["pstdio pstdio.planner detach-ticket-file --id PS-1 --file diagram.png"],
  },
  mutating: true,
  params: {
    id: params.text({ label: "Ticket shorthand or UUID", required: true }),
    file: params.text({ label: "Attachment name from list-ticket-files, or attachment ID", required: true }),
  },
  async run(ctx, input) {
    const { projectFiles } = await requireTicketDraftFiles(ctx);
    const tickets = await requireTickets(ctx, input.id);
    if (tickets.length > 1) throw new Error(`Ticket "${input.id}" is ambiguous. Use its UUID.`);
    const ticket = tickets[0]!;
    await refreshTicketCheckout(projectFiles, ticket);
    let removed: { id: string; name: string } | undefined;
    // The checkout cleanup runs in the ticket's write queue, so a concurrent save cannot upload
    // the local copy again between removing the attachment and removing its file.
    await changeTicketFiles(ctx, ticket.id, async (stored) => {
      const checkout = await readTicketImageCheckout(projectFiles, stored.shorthand);
      // Only listed names and IDs select an attachment. A stored name can belong to a second
      // upload that the list shows as "name (2)", so repeating a command never removes another file.
      const matches = ticketImagePaths(stored, checkout).filter(
        ({ name, attachment }) => attachment.id === input.file || name === input.file,
      );
      if (matches.length > 1) throw new Error(`Attachment name is ambiguous: ${input.file}. Use its ID.`);
      const match = matches[0];
      if (!match)
        throw new Error(
          `"${input.file}" is not an image attachment of ${stored.shorthand}. Run list-ticket-files to see its files.`,
        );
      // Only checkout entries link a local file to this attachment. An unlinked file with the
      // same name is unsaved local work and stays.
      const linked = Object.keys(checkout).filter((path) => checkout[path] === match.attachment.id);
      for (const path of linked) {
        const file = `${ticketFilesDir(stored.shorthand)}/${path}`;
        if (await projectFiles.exists(file)) await projectFiles.delete(file);
        delete checkout[path];
      }
      if (linked.length) await writeTicketImageCheckout(projectFiles, stored.shorthand, checkout);
      removed = { id: match.attachment.id, name: match.name };
      return {
        ...stored,
        attachments: (stored.attachments ?? []).filter(({ id }) => id !== match.attachment.id),
        updatedAt: new Date().toISOString(),
      };
    });
    await emitPlannerTicketsChanged(ctx, { ticketId: ticket.id });
    return { id: ticket.id, shorthand: ticket.shorthand, removed: removed! };
  },
});
