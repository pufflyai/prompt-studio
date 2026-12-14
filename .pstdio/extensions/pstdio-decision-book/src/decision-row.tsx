import { Badge, Button, HStack, IconButton, Stack, Text } from "@chakra-ui/react";
import { Tooltip } from "@pstdio/ui";
import { ChevronDown, ChevronRight, CircleDashed, CircleDot, GitFork, PanelsTopLeft } from "lucide-react";
import { useState } from "react";
import { plainText } from "./decision-links";

interface RowProps {
  title: string;
  description?: string;
  label: string;
  status?: string;
  context?: string;
  open: () => void;
  visual?: boolean;
  conflict?: string;
  level?: number;
}
export function DecisionRow({ title, description, label, status, open, visual, context, conflict, level }: RowProps) {
  const [expanded, show] = useState(false);
  const draft = status === "Draft" || status === "Proposed";
  const Icon = draft ? CircleDashed : CircleDot;
  const Chevron = expanded ? ChevronDown : ChevronRight;
  return (
    <Stack gap="0" borderBottomWidth="1px" borderColor="border.subtle" minW="0" ps={level ? `${level * 8}px` : 0}>
      <HStack gap="0" minW="0">
        {(description || context) && (
          <IconButton
            size="2xs"
            variant="ghost"
            color="fg.muted"
            aria-expanded={expanded}
            aria-label={`${expanded ? "Hide" : "Show"} details for ${label}`}
            onClick={() => show(!expanded)}
          >
            <Chevron />
          </IconButton>
        )}
        <Button
          size="sm"
          variant="ghost"
          flex="1"
          h="auto"
          minH="10"
          minW="0"
          justifyContent="start"
          py="xs"
          px="sm"
          textAlign="left"
          whiteSpace="normal"
          onClick={open}
          title={plainText(title)}
        >
          <HStack minW="0" w="full" gap="sm" flexWrap="wrap">
            <Text textStyle="label/S/regular" color="fg.muted">
              {label}
            </Text>
            <Text flex="1" minW="min(10rem,100%)" textStyle="label/M/medium" truncate>
              {plainText(title)}
            </Text>
            {conflict && (
              <Tooltip content={`Conflicts with ${conflict}`}>
                <Text as="span" color="orange.fg">
                  <GitFork size={14} aria-label={`Conflicts with ${conflict}`} />
                </Text>
              </Tooltip>
            )}
            {visual && <PanelsTopLeft size={14} aria-label="Canvas preview" />}
            {level !== undefined && (
              <Text color="fg.muted" textStyle="label/S/regular">
                L{level}
              </Text>
            )}
            {status && (
              <Badge variant="subtle" colorPalette={draft ? "gray" : "purple"} size="sm">
                <Icon size={12} />
                {status}
              </Badge>
            )}
          </HStack>
        </Button>
      </HStack>
      {expanded && (
        <Stack ps="8" pe="sm" pb="sm" gap="xs" color="fg.muted" overflowWrap="anywhere">
          {context && <Text textStyle="label/S/medium">{context}</Text>}
          {description && (
            <Text whiteSpace="pre-wrap" textStyle="paragraph/S/regular">
              {plainText(description)}
            </Text>
          )}
        </Stack>
      )}
    </Stack>
  );
}
