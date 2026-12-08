/** @jsxImportSource @emotion/react */
import {
  ScrollArea,
  ScrollAreaContent,
  ScrollAreaScrollbar,
  ScrollAreaThumb,
  ScrollAreaViewport,
} from "@ui-sdk/react/scroll-area";
import { Switch, SwitchThumb } from "@ui-sdk/react/switch";
import { Puzzle } from "lucide-react";
import { type ReactNode, useState } from "react";
import { EmptyState } from "../../components/feedback";
import { row, stack } from "../../components/layout";
import { SearchField } from "../../components/search-field";

export interface ExtensionListEntry {
  id: string;
  name: string;
  description?: string;
  icon?: ReactNode;
  version?: string;
  source?: string;
  enabled: boolean;
  status?: ReactNode;
}

export const ExtensionList = ({
  extensions,
  onEnabledChange,
}: {
  extensions: readonly ExtensionListEntry[];
  onEnabledChange?: (id: string, enabled: boolean) => void;
}) => {
  const [query, setQuery] = useState("");
  const search = query.trim().toLowerCase();
  const matches = extensions
    .filter(({ name, id, description, source }) =>
      [name, id, description, source].some((text) => text?.toLowerCase().includes(search)),
    )
    .sort((a, b) => a.name.localeCompare(b.name));
  return (
    <section
      aria-label="Installed extensions"
      css={{
        display: "grid",
        gridTemplateRows: "auto minmax(0, 1fr)",
        blockSize: "100%",
        minBlockSize: 0,
        inlineSize: "100%",
        maxInlineSize: "var(--pstdio-content-width)",
        marginInline: "auto",
      }}
    >
      <div css={{ padding: "var(--pstdio-space-md)" }}>
        <SearchField label="Search extensions" value={query} onChange={setQuery} />
      </div>
      <ScrollArea css={{ border: 0, borderRadius: 0, minBlockSize: 0 }}>
        <ScrollAreaViewport css={{ blockSize: "100%" }}>
          <ScrollAreaContent css={{ padding: "0 var(--pstdio-space-md)" }}>
            {matches.length === 0 ? (
              <EmptyState>{search ? "No matching extensions" : "No extensions installed"}</EmptyState>
            ) : (
              <ul css={{ listStyle: "none", padding: 0, margin: 0 }}>
                {matches.map(({ id, name, description, icon, version, source, enabled, status }) => (
                  <li
                    key={id}
                    css={[
                      row,
                      {
                        flexWrap: "nowrap",
                        gap: "var(--pstdio-space-md)",
                        paddingBlock: "var(--pstdio-space-md)",
                        borderBlockEnd: "var(--pstdio-border-width) solid var(--pstdio-border-subtle)",
                      },
                    ]}
                  >
                    <span
                      css={{
                        display: "grid",
                        placeItems: "center",
                        flex: "none",
                        inlineSize: "2rem",
                        blockSize: "2rem",
                        background: "var(--pstdio-surface-subtle)",
                        borderRadius: "var(--ui-radius)",
                      }}
                    >
                      {icon ?? <Puzzle aria-hidden="true" />}
                    </span>
                    <div css={[stack, { flex: 1, minInlineSize: 0, gap: "var(--pstdio-space-2xs)" }]}>
                      <div css={row}>
                        <strong>{name}</strong>
                        {version && (
                          <span css={{ color: "var(--ui-muted-foreground)", fontSize: "var(--pstdio-font-caption)" }}>
                            {version}
                          </span>
                        )}
                      </div>
                      {description && <span css={{ color: "var(--ui-muted-foreground)" }}>{description}</span>}
                      {(source || status) && (
                        <span
                          css={[row, { fontSize: "var(--pstdio-font-caption)", color: "var(--ui-muted-foreground)" }]}
                        >
                          {source}
                          {status}
                        </span>
                      )}
                    </div>
                    {onEnabledChange ? (
                      <Switch
                        aria-label={`Enable ${name}`}
                        checked={enabled}
                        onCheckedChange={(checked) => onEnabledChange(id, checked)}
                      >
                        <SwitchThumb />
                      </Switch>
                    ) : (
                      <span css={{ color: "var(--ui-muted-foreground)" }}>{enabled ? "Enabled" : "Disabled"}</span>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </ScrollAreaContent>
        </ScrollAreaViewport>
        <ScrollAreaScrollbar>
          <ScrollAreaThumb />
        </ScrollAreaScrollbar>
      </ScrollArea>
    </section>
  );
};
