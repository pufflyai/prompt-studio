import { create, createForm, remove, rename, showCreate, showDelete, showRename } from "./actions";
import { readChanges, readDiff } from "./diffs";
import { device, open, openHistory, openSession, openTerminal, resolveOpening } from "./navigation";
import { relatedOpenings } from "./related-openings";
import { sessionPresentation } from "./session-presentation";
export const commands = {
  "session-presentation": sessionPresentation,
  create: create,
  "create-form": createForm,
  delete: remove,
  rename: rename,
  "show-create": showCreate,
  "show-delete": showDelete,
  "show-rename": showRename,
  "read-changes": readChanges,
  "read-diff": readDiff,
  device: device,
  "resolve-opening": resolveOpening,
  "related-openings": relatedOpenings,
  open: open,
  "open-session": openSession,
  "open-history": openHistory,
  "open-terminal": openTerminal,
};
