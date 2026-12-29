import { createDb } from "../src/db/connection.pglite";

// Operate only on a deliberately selected historical copy. The installed
// application uses the locked conversion path instead.
const path = process.env.PSTDIO_DB_PATH;
if (!path) throw Error("Set PSTDIO_DB_PATH to a private PGlite copy.");
const connection = await createDb({ path });
await connection.close();
console.log("Historical migrations applied.");
