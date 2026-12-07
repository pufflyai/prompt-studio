import { Badge, Button, Text } from "@chakra-ui/react";
import { AlertMessage, SimpleCard, SimpleCardBody } from "@pstdio/ui";
import { ChevronDown, ChevronUp } from "lucide-react";
import { useState } from "react";
import { findRule, type Rule } from "./book-model";
import { BookOperation } from "./book-operation";
import type { BookData } from "./read";

export type SuggestionAction = "review" | "apply" | "reconcile" | "discard";
interface SuggestionProps {
  suggestion: BookData["suggestions"][number];
  rules: Rule[];
  unread: boolean;
  onRead: (id: string) => void;
  onOpen: (ref: string) => void;
  onAction: (id: string, action: SuggestionAction) => void;
}
export function BookSuggestion(props: SuggestionProps) {
  const { suggestion, rules, unread, onRead, onOpen, onAction } = props;
  const [expanded, setExpanded] = useState(false);
  const { issues } = suggestion;
  const status = suggestion.appliedRevision ? "Applied to working branch" : "Local draft";
  return (
    <SimpleCard>
      <SimpleCardBody>
        <div style={{ display: "flex", flexDirection: "column", gap: "var(--pstdio-space-xl)" }}>
          <div
            style={{
              display: "flex",
              alignItems: "center",
              gap: "var(--pstdio-space-md, 0.5rem)",
              justifyContent: "space-between",
              flexWrap: "wrap",
            }}
          >
            <div style={{ display: "flex", alignItems: "center", gap: "var(--pstdio-space-lg)" }}>
              <Badge colorPalette={suggestion.appliedRevision ? "green" : "blue"}>{status}</Badge>
              <Text color="fg.muted" textStyle="paragraph/XS/regular">
                {suggestion.id}
              </Text>
            </div>
            {unread && (
              <Badge colorPalette="blue" variant="plain">
                New
              </Badge>
            )}
          </div>
          <Text as="h2" textStyle="label/L/medium">
            {suggestion.title}
          </Text>
          <Text textStyle="paragraph/S/regular" color="fg.muted">
            {suggestion.reason}
          </Text>
          <div style={{ display: "flex", alignItems: "center", gap: "var(--pstdio-space-md)", flexWrap: "wrap" }}>
            {suggestion.operations.map((operation) => (
              <Badge key={`${operation.type}-${operation.after?.ref ?? operation.before?.ref}`}>
                {operation.type} {operation.after?.ref ?? operation.before?.ref}
              </Badge>
            ))}
          </div>
          <Button
            size="xs"
            variant="ghost"
            alignSelf="start"
            aria-expanded={expanded}
            onClick={() => {
              setExpanded(!expanded);
              onRead(suggestion.id);
            }}
          >
            {expanded ? <ChevronUp /> : <ChevronDown />}
            {expanded ? "Hide comparison" : "Review changes"}
          </Button>
          {expanded && (
            <div style={{ display: "flex", flexDirection: "column", gap: "var(--pstdio-space-2xl)" }}>
              {issues.length > 0 && (
                <AlertMessage status="warning" title="Reconciliation required">
                  {issues.join(" ")}
                </AlertMessage>
              )}
              {suggestion.operations.map((operation) => (
                <BookOperation
                  key={operation.after?.ref ?? operation.before!.ref}
                  operation={operation}
                  current={findRule(rules, operation.before?.ref ?? "")}
                  onOpen={onOpen}
                />
              ))}
              {suggestion.appliedRevision ? (
                <AlertMessage status="info" title="Working branch updated">
                  These are proposed branch changes. Review and commit them through the existing repository PR workflow.
                </AlertMessage>
              ) : (
                <>
                  {issues.length > 0 && (
                    <div style={{ display: "flex", flexDirection: "column", gap: "var(--pstdio-space-lg)" }}>
                      <Text textStyle="paragraph/S/regular">
                        Inspect the current branch content above. Keeping the proposal replaces it with the displayed
                        proposed version and clears previous local review.
                      </Text>
                      <div
                        style={{
                          display: "flex",
                          alignItems: "center",
                          flexWrap: "wrap",
                          gap: "var(--pstdio-space-lg)",
                        }}
                      >
                        <Button size="xs" variant="outline" onClick={() => onAction(suggestion.id, "reconcile")}>
                          Use proposed content against current
                        </Button>
                        <Button size="xs" variant="ghost" onClick={() => onAction(suggestion.id, "discard")}>
                          Discard suggestion
                        </Button>
                      </div>
                    </div>
                  )}
                  <div
                    style={{
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "space-between",
                      gap: "var(--pstdio-space-lg)",
                      flexWrap: "wrap",
                    }}
                  >
                    <div
                      style={{ display: "flex", alignItems: "center", gap: "var(--pstdio-space-lg)", flexWrap: "wrap" }}
                    >
                      <Button
                        size="xs"
                        variant="outline"
                        disabled={issues.length > 0 || suggestion.reviewed}
                        onClick={() => onAction(suggestion.id, "review")}
                      >
                        {suggestion.reviewed && !issues.length ? "Reviewed locally" : "Mark reviewed"}
                      </Button>
                      <Button
                        size="xs"
                        variant="solid"
                        disabled={issues.length > 0}
                        onClick={() => onAction(suggestion.id, "apply")}
                      >
                        Apply to working branch
                      </Button>
                    </div>
                  </div>
                </>
              )}
            </div>
          )}
        </div>
      </SimpleCardBody>
    </SimpleCard>
  );
}
