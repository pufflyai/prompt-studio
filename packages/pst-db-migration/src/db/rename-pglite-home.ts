// Database home publication holds the external lock throughout the rename (ADR 0104).
export { renameWithWindowsSharing as renamePgliteHome } from "pst-db/migration";
