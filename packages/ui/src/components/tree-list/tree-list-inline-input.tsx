import { Box, Flex, Input, Popover, Text } from "@chakra-ui/react";
import { type ReactNode, useId, useRef, useState } from "react";
import { Portal } from "../../utils/ui-scope";
import type { TreeListInlineInput } from "./tree-list.types";

interface TreeListInlineInputRowProps {
  input: TreeListInlineInput;
  icon?: ReactNode;
  level: number;
  onEscape?: () => void;
}

const paddingLeft = (level: number) => {
  if (level <= 0) return "sm";
  return `calc(var(--chakra-spacing-1) + ${level} * 12px)`;
};

export const TreeListInlineInputRow = (props: TreeListInlineInputRowProps) => {
  const { input, icon, level, onEscape } = props;
  const [value, setValue] = useState(input.defaultValue ?? "");
  const [error, setError] = useState<string>();
  const [submitting, setSubmitting] = useState(false);
  const errorId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const submittingRef = useRef(false);

  const commit = async () => {
    if (submittingRef.current) return;
    submittingRef.current = true;
    setSubmitting(true);
    setError(undefined);
    try {
      await input.onCommit(value.trim());
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not create file.");
    } finally {
      submittingRef.current = false;
      setSubmitting(false);
    }
  };

  return (
    <Flex
      h="1.75rem"
      w="full"
      minW="0"
      alignItems="center"
      gap="1"
      pr="sm"
      pl={paddingLeft(level)}
      onMouseDown={(event) => event.stopPropagation()}
    >
      {icon ? (
        <Box
          boxSize="16px"
          color="fg.muted"
          flexShrink={0}
          display="inline-flex"
          alignItems="center"
          justifyContent="center"
          css={{ "& > svg": { width: "16px", height: "16px" } }}
        >
          {icon}
        </Box>
      ) : null}
      <Input
        ref={inputRef}
        autoFocus
        size="xs"
        value={value}
        readOnly={submitting}
        aria-label={input.ariaLabel}
        aria-invalid={Boolean(error) || undefined}
        aria-describedby={error ? errorId : undefined}
        placeholder={input.placeholder}
        onChange={(event) => {
          setValue(event.currentTarget.value);
          setError(undefined);
        }}
        onBlur={() => {
          if (!submittingRef.current) input.onCancel?.();
        }}
        onKeyDown={(event) => {
          event.stopPropagation();
          if (event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229) return;
          if (event.key === "Enter") {
            event.preventDefault();
            void commit();
          }
          if (event.key === "Escape" && !submittingRef.current) {
            event.preventDefault();
            if (error) setError(undefined);
            else {
              onEscape?.();
              input.onCancel?.();
            }
          }
        }}
      />
      {error && (
        <Popover.Root
          open
          autoFocus={false}
          closeOnEscape={false}
          closeOnInteractOutside={false}
          positioning={{
            placement: "bottom-start",
            strategy: "fixed",
            getAnchorRect: () => inputRef.current?.getBoundingClientRect() ?? null,
          }}
        >
          <Portal>
            <Popover.Positioner>
              <Popover.Content w="fit-content" maxW="xs">
                <Text id={errorId} role="alert" px="sm" py="xs" color="fg.error" textStyle="paragraph/XS/regular">
                  {error}
                </Text>
              </Popover.Content>
            </Popover.Positioner>
          </Portal>
        </Popover.Root>
      )}
    </Flex>
  );
};
