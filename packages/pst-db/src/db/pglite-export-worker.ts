import { join } from "node:path";
import { PGlite as CurrentPGlite } from "@electric-sql/pglite";
import { PGlite } from "pglite-previous";
import { exportDatabaseAsJson } from "./database-json-export";
import { fullIcuData } from "./icu-data";
import { pgliteIdentity } from "./pglite-identity";

// This worker only reads a home that startup is about to move aside. A home without an engine
// marker was written by the previous engine; a marked one by an earlier current-engine build.
const [database, directory, assets, proof] = process.argv.slice(2);
if (!database || !directory) throw new Error("Expected database and export directories");
const marked = await Bun.file(join(database, ".pstdio-engine.json")).exists();
const engine = assets ? join(assets, marked ? "pglite" : "pglite-previous") : undefined;
const options = engine
  ? {
      wasmModule: await WebAssembly.compile(await Bun.file(join(engine, "pglite.wasm")).arrayBuffer()),
      fsBundle: Bun.file(join(engine, "pglite.data")),
    }
  : {};
const db = marked
  ? await CurrentPGlite.create(database, {
      ...pgliteIdentity,
      pgliteWasmModule: options.wasmModule,
      fsBundle: options.fsBundle,
      ...(engine && { extensions: { fullIcuData: fullIcuData(Bun.file(join(engine, "icudt76l.dat.zst"))) } }),
    })
  : await PGlite.create(database, { ...pgliteIdentity, ...options });
try {
  // Both engines report PostgreSQL 17. Verify the 0.45 journal before
  // retiring an unmarked home so losing a dotfile cannot reset a current one.
  if (!marked && proof === "verify-unmarked") {
    const result = await db.query<{ hash: string }>(
      "SELECT hash FROM drizzle.__drizzle_migrations ORDER BY created_at LIMIT 1",
    );
    if (result.rows[0]?.hash !== "b07dd09fd503b153945b8c24fd810df62fc8bbf9438a2c1dfaec9edf728d1582")
      throw Error("Unrecognized database journal");
  }
  await exportDatabaseAsJson(db, directory);
} finally {
  await db.close();
}
console.log(JSON.stringify({ completed: true }));
