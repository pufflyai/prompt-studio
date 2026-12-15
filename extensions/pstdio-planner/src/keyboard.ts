import { defineKeybinding } from "@pstdio/sdk/extensions";
import { createTicketCommand } from "./commands/create-ticket";
import { changeKeyboardStatus, keyboardStatusOptions } from "./commands/keyboard-status";
import { startWorkCommand } from "./commands/start-work";
import { breakIntoSubTicketsCommand, refineTicketCommand } from "./commands/ticket-actions";
import { ticketResourceKind } from "./resource-kinds";
export const plannerKeyboardCommands = [changeKeyboardStatus, keyboardStatusOptions];
export const plannerShortcuts = [
  defineKeybinding({
    id: "create-ticket",
    layer: "create",
    key: ticketResourceKind.ref.id[0]!.toUpperCase(),
    action: { kind: "command", target: { command: createTicketCommand.ref } },
  }),
  ...(
    [
      ["status", "S", changeKeyboardStatus],
      ["refine", "R", refineTicketCommand],
      ["implement", "I", startWorkCommand],
      ["children", "B", breakIntoSubTicketsCommand],
    ] as const
  ).map(([id, key, command]) =>
    defineKeybinding({
      id: `current-${id}`,
      layer: "current",
      key,
      targetScope: "resource",
      when: { resourceType: [ticketResourceKind.ref] },
      action: { kind: "command", target: { command: command.ref } },
    }),
  ),
];
