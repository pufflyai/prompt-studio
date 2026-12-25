// Database home publication holds the external lock throughout the rename (ADR 0104).
export { renameWithWindowsSharing as renamePgliteHome } from "./rename-with-windows-sharing";
