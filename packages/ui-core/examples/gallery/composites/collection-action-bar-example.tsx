/** @jsxImportSource @emotion/react */
import { CollectionActionBar } from "@pstdio/ui-core/collection-action-bar";
import {
  DisplaySection,
  DisplaySwitch,
  emptyFilter,
  FilterChips,
  FilterPicker,
  filterCount,
  matchesFilter,
} from "@pstdio/ui-core/components";
import { useState } from "react";
import { muted } from "../layout";
import { collectionCriteria, collectionSurface, StatusLabel } from "./collection-layout";
import { initialWork, stages } from "./kanban-data";
import { workFilterFields, workFilterRecord } from "./work-filters";

const fields = workFilterFields(initialWork);

export const CollectionActionBarExample = () => {
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState(emptyFilter);
  const [showOwner, setShowOwner] = useState(true);
  const search = query.trim().toLowerCase();
  const matches = initialWork.filter(
    (item) =>
      matchesFilter(filter, workFilterRecord(item)) && `${item.title} ${item.owner}`.toLowerCase().includes(search),
  );

  return (
    <div css={[collectionSurface, { maxInlineSize: "var(--pstdio-content-width)" }]}>
      <CollectionActionBar
        label="Release task actions"
        leading="Release tasks"
        search={{
          label: "Search release tasks",
          value: query,
          onChange: setQuery,
          resultLabel: `${matches.length} of ${initialWork.length}`,
        }}
        filter={{
          label: "Filter",
          count: filterCount(filter),
          panel: <FilterPicker fields={fields} filter={filter} onChange={setFilter} />,
        }}
        display={{
          label: "Display settings",
          panel: (
            <DisplaySection title="Properties">
              <DisplaySwitch label="Owner" checked={showOwner} onChange={setShowOwner} />
            </DisplaySection>
          ),
        }}
      />
      {filterCount(filter) > 0 && (
        <div css={collectionCriteria}>
          <FilterChips fields={fields} filter={filter} onChange={setFilter} />
        </div>
      )}
      {matches.length ? (
        <ul css={{ listStyle: "none", margin: 0, padding: 0 }}>
          {matches.map((item) => {
            const status = stages.find(({ id }) => item.stage === id);
            return (
              <li
                key={item.id}
                css={{
                  display: "flex",
                  alignItems: "center",
                  gap: "var(--pstdio-space-md)",
                  padding: "var(--pstdio-space-sm) var(--pstdio-space-lg)",
                  "& + li": { borderBlockStart: "var(--pstdio-border-width) solid var(--pstdio-border-subtle)" },
                }}
              >
                <span css={{ marginInlineEnd: "auto" }}>{item.title}</span>
                {showOwner && <span css={muted}>{item.owner}</span>}
                {status && <StatusLabel label={status.label} tone={status.tone} />}
              </li>
            );
          })}
        </ul>
      ) : (
        <p role="status" css={[muted, { padding: "var(--pstdio-space-lg)" }]}>
          No matching release tasks.
        </p>
      )}
    </div>
  );
};
