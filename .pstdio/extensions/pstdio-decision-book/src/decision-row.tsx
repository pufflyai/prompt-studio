import { Button, HStack, Stack, Text } from "@chakra-ui/react";
import { CircleDashed, CircleDot, PanelsTopLeft } from "lucide-react";
import { plainText } from "./decision-links";

interface RowProps {
  title: string;
  description?: string;
  label: string;
  status?: string;
  context?: string;
  open: () => void;
  visual?: boolean;
}
export function DecisionRow({ title, description, label, status, open, visual, context }: RowProps) {
  const draft = status === "Draft";
  const Icon = draft ? CircleDashed : CircleDot;
  return (
    <Stack gap="0" borderBottomWidth="1px" borderColor="border.subtle" py="xs">
      <Button
        size="sm"
        variant="ghost"
        w="full"
        h="auto"
        minW="0"
        justifyContent="start"
        py="sm"
        textAlign="left"
        whiteSpace="normal"
        onClick={open}
      >
        <Stack minW="0" w="full" gap="xs">
          <HStack gap="sm" flexWrap="wrap">
            <Text textStyle="label/S/regular" color="fg.muted">
              {label}
            </Text>
            {status && (
              <HStack gap="xs" color={draft ? "fg.muted" : "purple.fg"} textStyle="label/S/medium">
                <Icon size={13} />
                {status}
              </HStack>
            )}
            {context && (
              <Text color="fg.muted" textStyle="label/S/regular">
                {context}
              </Text>
            )}
            {visual && <PanelsTopLeft size={14} aria-label="Canvas preview" />}
          </HStack>
          <Text textStyle="label/M/medium" overflowWrap="anywhere">
            {plainText(title)}
          </Text>
          {description && (
            <Text lineClamp={2} textStyle="paragraph/S/regular" color="fg.muted" overflowWrap="anywhere">
              {plainText(description).replace(/\s+/g, " ").trim()}
            </Text>
          )}
        </Stack>
      </Button>
    </Stack>
  );
}
