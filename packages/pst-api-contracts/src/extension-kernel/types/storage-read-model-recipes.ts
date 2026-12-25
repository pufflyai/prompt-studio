import type { JsonValue } from "./json";

/** Immutable declaration data. Expressions are never accepted in a read request. */
export type RecordModelExpression =
  | { literal: JsonValue }
  | { field: string; up?: 0 | 1 }
  | { parameter: string }
  | { variable: string }
  | { get: RecordModelExpression; key: string | RecordModelExpression }
  | {
      op:
        | "eq"
        | "gt"
        | "lt"
        | "and"
        | "or"
        | "not"
        | "if"
        | "missing"
        | "isString"
        | "isInteger"
        | "isBoolean"
        | "isObject"
        | "isArray"
        | "nonblank"
        | "length"
        | "keys"
        | "unique"
        | "first"
        | "flatten"
        | "textContains"
        | "equalsIgnoreCase";
      args: readonly RecordModelExpression[];
    }
  | {
      each: RecordModelExpression;
      as: string;
      mode: "every" | "some" | "map" | "filter";
      where: RecordModelExpression;
    };

export type RecordModelInput = JsonValue | { parameter: string };

/** Named plan predicates belong to the declaration, not to caller-supplied SQL or expression trees. */
export type RecordModelPredicate =
  | { all: readonly RecordModelPredicate[] }
  | { any: readonly RecordModelPredicate[] }
  | { not: RecordModelPredicate }
  | { test: RecordModelExpression }
  | { relation: string; where?: RecordModelPredicate; selectionParameter?: string }
  | {
      field: string;
      op: "eq" | "ne" | "gt" | "gte" | "lt" | "lte" | "in" | "notIn" | "contains" | "overlaps" | "containsAll";
      value: RecordModelInput;
    }
  | { field: string; op: "missing" | "empty" | "notEmpty" };

export type RecordModelFieldType = "string" | "number" | "boolean" | "array" | "object";

export interface RecordModelField {
  type: RecordModelFieldType;
  /** Use key for structured identity or order metadata. Projection evaluates a local
   * file-valued field for the selected rows. Predicates still build their own indexes. */
  role?: "key" | "projection";
  path?: readonly string[];
  derive?:
    | { kind: "string" }
    | { kind: "timestamp" }
    | { kind: "markdownTitle"; fallbackPath: readonly string[]; empty: string }
    | { kind: "stringList"; trim?: boolean; exclude?: readonly string[] }
    /** Members are JSON strings [property] and [property, option] for indexed lookups. */
    | { kind: "selections"; selectionPath: readonly string[]; mode?: "members" }
    | { kind: "expression"; expression: RecordModelExpression }
    | { kind: "date"; field: string; viewerParameter: string; part: "day" | "text" | "timestamp" }
    | { kind: "enum"; field: string; optionsParameter: string; mode: "first-known" | "known-array" | "rank" | "group" }
    | { kind: "itemKey"; prefix: string; codec: "utf16hex-v1" | "project-collection-v1" }
    | {
        kind: "condition";
        cases: readonly { when: RecordModelPredicate; value: JsonValue }[];
        otherwise: JsonValue;
      };
  lookup?: { relation: string; field: string };
}

export interface RecordModelRelation {
  model: string;
  on: readonly {
    sourceField: string;
    targetField: string;
    op?: "eq" | "contains" | "containedBy";
  }[];
}

export interface RecordModelOrder {
  field: string;
  direction: "asc" | "desc";
  /** Existing Planner natural string order; missing remains last in either direction. */
  localeParameter?: string;
}
