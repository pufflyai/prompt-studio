import type { BoardView, BoardViewCreate, BoardViews, BoardViewUpdate } from "../../board-views";
import type { Localizable } from "../l10n";
import type { ViewFilterGroup, ViewSort } from "./collection-view";
import type { CommandRef } from "./commands";
import type { CollectionRef, ContributionDefinition, ViewRef } from "./contribution-identity";
import type { EventRef } from "./events";

export type { BoardView, BoardViewCreate, BoardViews, BoardViewUpdate } from "../../board-views";

/** Independent data source for shared saved queries. Both commands must be owned and read-only. */
export interface CollectionDefinition extends ContributionDefinition<"collection"> {
  title?: Localizable<string>;
  fields: CommandRef;
  query: CommandRef;
  defaultQuery?: { filter?: ViewFilterGroup; sorts?: ViewSort[] };
  refreshEvents?: readonly (EventRef | `${string}.${string}`)[];
}

/** A stable field and its allowed operations. Conditions are derived from kind by the host. */
export type CollectionField = Omit<
  import("../../board-views").BoardField,
  "conditions" | "displayable" | "groupable"
> & {
  groupable?: boolean;
  displayable?: boolean;
};

/** Project saved queries, shared with the dashboard and CLI. */
export interface ExtensionViewsApi {
  list(board: ViewRef | CollectionRef): Promise<BoardViews>;
  create(board: ViewRef | CollectionRef, input: BoardViewCreate): Promise<BoardView>;
  update(board: ViewRef | CollectionRef, id: string, input: BoardViewUpdate): Promise<BoardView>;
  remove(board: ViewRef | CollectionRef, id: string): Promise<{ deleted: boolean }>;
  reorder(board: ViewRef | CollectionRef, ids: string[]): Promise<BoardViews>;
  setDefault(board: ViewRef | CollectionRef, id: string | null): Promise<BoardViews>;
}
