import { params } from "@pstdio/sdk/extensions";
import { renderTreeRow, TreeAction } from "@pstdio/sdk/extensions/components";
import { deleteTicketFileCommand, renameTicketFileCommand } from "./commands/ticket-files";
export const renderFileRow = (ticketId: string, fileId: string, name: string) =>
  renderTreeRow(
    <>
      <TreeAction
        id="rename"
        label="Rename"
        icon="Pencil"
        command={renameTicketFileCommand.ref}
        params={{ ticketId, fileId, name }}
        submitLabel="Save"
        input={{ name: params.text({ label: "File name", required: true, defaultValue: name }) }}
      />
      <TreeAction
        id="delete"
        label="Delete"
        icon="Trash"
        command={deleteTicketFileCommand.ref}
        params={{ ticketId, fileId }}
      />
    </>,
  );

import type { TreeAction as Command, TreeNode } from "@pstdio/sdk/extensions";
export const renderAppendTicket = (node: TreeNode, actions: Command[]) => {
  Object.assign(
    node,
    renderTreeRow(
      [...(node.contextMenuActions ?? []), ...actions].map((action) => <TreeAction key={action.id} {...action} />),
    ),
  );
};
