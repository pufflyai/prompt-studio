import { version } from "./sqlite/schema";

// Diagnostics must also work if opening the database itself fails.
export const bundledSchemaVersion = () => `sqlite-${version}`;
