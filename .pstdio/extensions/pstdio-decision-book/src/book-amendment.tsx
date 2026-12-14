import { Badge, Button, HStack, Stack, Text } from "@chakra-ui/react";
import { AlertMessage, SimpleCard, SimpleCardBody } from "@pstdio/ui";
import { ChevronDown, ChevronUp } from "lucide-react";
import { useState } from "react";
import { findRule, type Rule } from "./book-model";
import { BookOperation } from "./book-operation";
import type { BookData } from "./read";

export type AmendmentAction = "review" | "apply" | "reconcile" | "discard";
export interface AmendmentProps {
  amendment: BookData["amendments"][number];
  rules: Rule[];
  onOpen: (ref: string) => void;
  onAction: (amendment: AmendmentProps["amendment"], action: AmendmentAction) => void;
}
export function BookAmendment(props: AmendmentProps) {
  const { amendment, rules, onOpen, onAction } = props;
  const [expanded, setExpanded] = useState(false);
  const { issues } = amendment;
  return (
    <SimpleCard>
      <SimpleCardBody>
        <Stack gap="md">
          <Badge alignSelf="start" colorPalette={issues.length ? "orange" : "blue"}>
            {issues.length ? "Reconciliation required" : "Proposed rule change"}
          </Badge>
          <Text as="h2" textStyle="label/L/medium">
            {amendment.title}
          </Text>
          <Text textStyle="paragraph/S/regular" color="fg.muted">
            {amendment.reason}
          </Text>
          <HStack gap="xs" flexWrap="wrap">
            {amendment.operations.map((operation) => (
              <Badge key={`${operation.type}-${operation.after?.ref ?? operation.before?.ref}`}>
                {operation.type} {operation.after?.ref ?? operation.before?.ref}
              </Badge>
            ))}
          </HStack>
          <Button
            size="xs"
            variant="ghost"
            alignSelf="start"
            aria-expanded={expanded}
            onClick={() => setExpanded(!expanded)}
          >
            {expanded ? <ChevronUp /> : <ChevronDown />}
            {expanded ? "Hide comparison" : "Review changes"}
          </Button>
          {expanded && (
            <Stack gap="lg">
              {issues.length > 0 && (
                <AlertMessage status="warning" title="Reconciliation required">
                  {issues.join(" ")}
                </AlertMessage>
              )}
              {amendment.operations.map((operation) => (
                <BookOperation
                  key={operation.after?.ref ?? operation.before!.ref}
                  operation={operation}
                  current={findRule(rules, operation.before?.ref ?? "")}
                  onOpen={onOpen}
                />
              ))}
              {issues.length > 0 && (
                <Stack gap="sm">
                  <Text textStyle="paragraph/S/regular">
                    Inspect the current branch content above. Keeping the proposal replaces it with the displayed
                    proposed version and clears previous local review.
                  </Text>
                  <HStack flexWrap="wrap" gap="sm">
                    <Button size="xs" variant="outline" onClick={() => onAction(amendment, "reconcile")}>
                      Use proposed content against current
                    </Button>
                    <Button size="xs" variant="ghost" onClick={() => onAction(amendment, "discard")}>
                      Discard change
                    </Button>
                  </HStack>
                </Stack>
              )}
              <HStack justify="space-between" gap="sm" flexWrap="wrap">
                <HStack gap="sm" flexWrap="wrap">
                  <Button
                    size="xs"
                    variant="outline"
                    disabled={issues.length > 0 || amendment.reviewed}
                    onClick={() => onAction(amendment, "review")}
                  >
                    {amendment.reviewed && !issues.length ? "Reviewed locally" : "Mark reviewed"}
                  </Button>
                  <Button
                    size="xs"
                    variant="solid"
                    disabled={issues.length > 0}
                    onClick={() => onAction(amendment, "apply")}
                  >
                    Apply to working branch
                  </Button>
                </HStack>
              </HStack>
            </Stack>
          )}
        </Stack>
      </SimpleCardBody>
    </SimpleCard>
  );
}
