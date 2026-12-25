import type { SQLQueryBindings } from "bun:sqlite";
import { spyOn } from "bun:test";
import type { ModelStatements } from "./statements";

/** Observe actual admitted SQL/bindings while preserving the original SQLite statements and results. */
export const observeRelationPlans = (statements: ModelStatements) => {
  const found: { sql: string; bindings: readonly SQLQueryBindings[]; details: string[] }[] = [];
  const explain = statements.explain.bind(statements);
  const prepared = statements.get.bind(statements);
  const record = (sql: string, bindings: readonly SQLQueryBindings[], details: { detail: string }[]) => {
    found.push({ sql, bindings: [...bindings], details: details.map((row) => row.detail) });
  };
  const explained = spyOn(statements, "explain").mockImplementation((sql, bindings) => {
    const result = explain(sql, bindings);
    record(sql, bindings, result);
    return result;
  });
  const selected = spyOn(statements, "get").mockImplementation((sql) => {
    const statement = prepared(sql);
    return new Proxy(statement, {
      get(target, property) {
        const method = Reflect.get(target, property, target);
        if (typeof method !== "function") return method;
        return (...bindings: SQLQueryBindings[]) => {
          if (/^\s*SELECT/.test(sql) && ["get", "all", "iterate"].includes(String(property)))
            record(sql, bindings, explain(sql, bindings));
          return Reflect.apply(method, target, bindings);
        };
      },
    });
  });
  return {
    found,
    close() {
      explained.mockRestore();
      selected.mockRestore();
    },
  };
};
