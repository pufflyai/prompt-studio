export type Json = null | boolean | number | string | Json[] | { [key: string]: Json };
export type JsonObject = { [key: string]: Json };

/** Canonical relay order, independent of wall time. */
export type Pos = number;
export const POS_SLOTS = 4096;
export const pos = (seq: number, index: number) => seq * POS_SLOTS + index;
export const seqOf = (p: Pos) => Math.floor(p / POS_SLOTS);
export type Stamp = [Pos, string];
export type Stamps = Record<string, Stamp>;

export interface Change {
  id: string;
  /** Owner-qualified kind, for example pstdio.planner/ticket. */
  kind: string;
  set?: Record<string, Json>;
  unset?: string[];
  /** Terminal tombstone: no later edit can revive this address. */
  del?: true;
  /** Declared text pointer to base64 Yjs update. */
  text?: Record<string, string>;
  /** Per-path bases retained when unsent offline edits are folded. */
  pbase?: Record<string, Pos>;
}

export interface Save {
  id: string;
  device: string;
  base: Pos;
  conditional?: boolean;
  /** A returning device contributes an item only if the ordered stream still lacks its identity. */
  legacyCreate?: true;
  changes: Change[];
  /** Informational only; never used to resolve edits. */
  at: number;
  actor?: string;
  /** Local save identities represented by an offline folded save. */
  supersedes?: string[];
}

export interface OrderedBatch {
  seq: number;
  device: string;
  counter: number;
  saves: Save[];
}

export interface RecordState {
  id: string;
  kind: string;
  val: JsonObject;
  /** Canonical value while pending local saves change the visible value. */
  canon: JsonObject | null;
  stamps: Stamps;
  rev: Pos;
  deleted: boolean;
  vdeleted: boolean;
  texts?: Record<string, string>;
  /** Completed local graphs while planning pending writes. Never serialized as canonical state. */
  optimisticTexts?: Record<string, string>;
}

export interface KindSchema {
  /** Equality columns followed by ordering columns; pointers or dotted nested paths. */
  indexes?: string[][];
  text?: string[];
  /** Map with keys <role>:<targetId>. May be nested. */
  refs?: string;
}
export type Schema = Record<string, KindSchema>;
export type Cursor = [Json, string];

export interface WindowQuery {
  kind: string;
  where?: Record<string, Json>;
  orderBy?: string;
  desc?: boolean;
  offset?: number;
  limit: number;
  after?: Cursor;
  count?: boolean;
  /** Host-only literal prefix filter, applied before paging. */
  prefix?: { field: string; value: string };
}

export interface WindowResult {
  rows: { id: string; val: JsonObject; rev: Pos }[];
  total?: number;
  next: Cursor | null;
  at: Pos;
}

export interface CountQuery {
  kind: string;
  where?: Record<string, Json>;
  groupBy?: string;
  prefix?: { field: string; value: string };
}
