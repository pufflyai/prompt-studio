import { defineCommand } from "../index";
import { Action, composeView, defineComponentView } from "./index";

const presentation = composeView("resourceList", ({ toolbar, content, dialog }) => (
  <>
    {toolbar}
    {content}
    {dialog}
  </>
));
const query = () => ({ rows: [] });
const shared = { query, initialPageSize: 20 };
defineComponentView({ id: "list", title: "List", presentation, source: { ...shared, onRowActivate: () => {} } });
defineComponentView({
  id: "list",
  title: "List",
  presentation,
  // @ts-expect-error A misspelled callback is not part of the source contract.
  source: { query, onRowActivte: () => {} },
});

const open = defineCommand({ id: "open", title: "Open", async run() {} });
void (<Action subject="view" command={open.ref} when={{ metadata: { status: "open", archived: false } }} />);
// @ts-expect-error Conditions compare one plain value per key.
void (<Action subject="view" command={open.ref} when={{ metadata: { status: ["open", "review"] } }} />);
// @ts-expect-error Conditions compare one plain value per key.
void (<Action subject="view" command={open.ref} disabledWhen={{ metadata: { status: { id: "open" } } }} />);
