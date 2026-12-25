import { defineKeybinding, type ViewRef } from "@pstdio/sdk/extensions";
import type { MarmaladeAction } from "./marmalade.types";
import { executeMarmalade } from "./marmalade-commands";
import { marmaladeTools } from "./marmalade-tools";

const actions: readonly (readonly [string, MarmaladeAction])[] = [
  ...marmaladeTools.map(({ key, id }) => [key, { type: "tool", tool: id }] as const),
  ["Mod+Z", { type: "undo" }],
  ["Mod+Shift+Z", { type: "redo" }],
  ["Mod+D", { type: "duplicate" }],
  ["Mod+G", { type: "group" }],
  ["Mod+Shift+G", { type: "ungroup" }],
  ["Delete", { type: "delete" }],
];

export const marmaladeShortcuts = (editor: ViewRef) =>
  actions.map(([key, action]) =>
    defineKeybinding({
      id: action.type === "tool" ? `marmalade-tool-${action.tool}` : `marmalade-${action.type}`,
      key,
      // Single-letter tool keys type text, so they live in shortcut mode; modifier chords stay direct.
      ...(action.type === "tool" ? { layer: "current" as const } : {}),
      // The resource scope sends the open document, from the canvas and from Layers and Properties alike.
      targetScope: "resource",
      when: { view: [editor] },
      action: { kind: "command", target: { command: executeMarmalade.ref, params: { action } } },
    }),
  );
