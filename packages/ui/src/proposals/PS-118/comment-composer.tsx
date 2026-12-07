import { Badge, Button, IconButton, Text } from "@chakra-ui/react";
import { AtSign, Bot, X } from "lucide-react";
import { useState } from "react";
import { SearchableMenu } from "@/components/overlays/searchable-menu";
import { ActivityComposer } from "./activity-composer";
import { agents, author, type ReviewDraft } from "./review-fixtures";

interface CommentComposerProps {
  draft: ReviewDraft;
  onChange: (draft: ReviewDraft) => void;
  onSubmit: () => void;
}

export function CommentComposer({ draft, onChange, onSubmit }: CommentComposerProps) {
  const [pickerOpen, setPickerOpen] = useState(false);
  return (
    <div className="pstdio-stack" data-activity-composer style={{ gap: "var(--pstdio-space-md)" }}>
      {draft.quote && (
        <div className="pstdio-row" style={{ alignItems: "start", justifyContent: "space-between" }}>
          <Text textStyle="paragraph/S/regular" color="fg.muted">
            “{draft.quote}”
          </Text>
          <IconButton
            variant="ghost"
            size="2xs"
            aria-label="Remove quote"
            onClick={() => onChange({ ...draft, quote: undefined })}
          >
            <X />
          </IconButton>
        </div>
      )}
      <ActivityComposer
        actor={author}
        variant="compact"
        value={draft.text}
        placeholder={draft.threadId ? "Leave a reply…" : "Leave a comment, @ to ask an agent…"}
        submitLabel={draft.target ? "Review and send" : "Submit comment"}
        onChange={(text) => {
          onChange({ ...draft, text });
          if (text.endsWith("@")) setPickerOpen(true);
        }}
        onSubmit={onSubmit}
        onAttach={() => onChange({ ...draft, text: `${draft.text} Attached review-notes.md (sample)`.trim() })}
        actions={
          <>
            <SearchableMenu
              open={pickerOpen}
              onOpenChange={({ open }) => setPickerOpen(open)}
              trigger={
                <Button variant="ghost" size="2xs" type="button">
                  <AtSign />
                  Agent
                </Button>
              }
              searchPlaceholder="Find an agent or model"
              emptyState={<p style={{ padding: "var(--pstdio-space-lg)" }}>No matching agents</p>}
              items={agents.map((target) => ({
                id: target.harnessId,
                label: `@${target.handle}`,
                icon: Bot,
                secondaryLabel: target.available ? undefined : "Not installed",
                isDisabled: !target.available,
                isSelected: draft.target?.harnessId === target.harnessId,
                onSelect: () => {
                  onChange({ ...draft, target, text: draft.text.replace(/@$/, "") });
                  setPickerOpen(false);
                },
              }))}
            />
            {draft.target && (
              <div className="pstdio-row" style={{ minWidth: 0, gap: 0 }}>
                <Badge variant="chip" minW="0">
                  <p style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                    @{draft.target.handle}
                  </p>
                </Badge>
                <IconButton
                  type="button"
                  variant="ghost"
                  size="2xs"
                  aria-label="Remove agent"
                  onClick={() => onChange({ ...draft, target: undefined })}
                >
                  <X />
                </IconButton>
              </div>
            )}
            {draft.threadId && (
              <Button type="button" size="2xs" variant="ghost" onClick={() => onChange({ text: "" })}>
                Cancel reply
              </Button>
            )}
          </>
        }
      />
    </div>
  );
}
