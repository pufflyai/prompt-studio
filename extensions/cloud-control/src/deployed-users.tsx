import "@pstdio/ui/style.css";
import { directoryView } from "./deployed-directory-view";
import { UsersTable } from "./deployed-users-table";

export default directoryView(
  (client, cursor, signal) => client.commands["deployed.users-list"].query({ cursor }).refresh(signal),
  UsersTable,
);
