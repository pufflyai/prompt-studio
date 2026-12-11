import { Box, CloseButton, Flex, Input, Popover, Text } from "@chakra-ui/react";
import { type ReactNode, useId, useLayoutEffect, useRef, useState } from "react";
import { Portal } from "../../utils/ui-scope";
import type { TreeListInlineInput } from "./tree-list.types";
import { findRowElement } from "./use-tree-list-keyboard-navigation";

interface TreeListInlineInputRowProps {
  input: TreeListInlineInput;
  icon?: ReactNode;
  level: number;
  onEscape?: () => void;
  onCommitStart?: () => void;
}

const paddingLeft = (level: number) => {
  if (level <= 0) return "sm";
  return `calc(var(--chakra-spacing-1) + ${level} * 12px)`;
};

export const TreeListInlineInputRow = (props: TreeListInlineInputRowProps) => {
  const { input, icon, level, onEscape, onCommitStart } = props;
  const [value, setValue] = useState(input.defaultValue ?? "");
  const [error, setError] = useState<string>();
  const [submitting, setSubmitting] = useState(false);
  const errorId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const dismissRef = useRef<HTMLButtonElement>(null);
  const submittingRef = useRef(false);
  const returnFocus = useRef<{ root: HTMLElement; id: string } | null>(null);

  useLayoutEffect(
    () => () => {
      const target = returnFocus.current;
      if (!target) return;
      requestAnimationFrame(() => {
        const doc = target.root.ownerDocument;
        if (doc.activeElement === doc.body) findRowElement(target.root, target.id)?.focus();
      });
    },
    [],
  );

  const rememberReturnFocus = () => {
    const root = inputRef.current?.closest<HTMLElement>("[role=listbox]");
    if (root && input.returnFocusId) returnFocus.current = { root, id: input.returnFocusId };
  };

  const cancel = () => {
    rememberReturnFocus();
    onEscape?.();
    input.onCancel?.();
  };

  const commit = async () => {
    if (submittingRef.current) return;
    submittingRef.current = true;
    setSubmitting(true);
    setError(undefined);
    try {
      rememberReturnFocus();
      onCommitStart?.();
      await input.onCommit(value.trim());
    } catch (cause) {
      returnFocus.current = null;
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
        onBlur={(event) => {
          if (event.relatedTarget && event.relatedTarget === dismissRef.current) return;
          returnFocus.current = null;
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
            cancel();
          }
          if (event.key === "Tab" && !event.shiftKey && dismissRef.current) {
            event.preventDefault();
            dismissRef.current.focus();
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
                <Flex gap="xs" alignItems="center" pl="sm" pr="xs" py="xs">
                  <Text id={errorId} role="alert" color="fg.error" textStyle="paragraph/XS/regular">
                    {error}
                  </Text>
                  <CloseButton
                    ref={dismissRef}
                    size="xs"
                    aria-label="Dismiss error"
                    onMouseDown={(event) => event.preventDefault()}
                    onBlur={(event) => {
                      if (event.relatedTarget !== inputRef.current) input.onCancel?.();
                    }}
                    onClick={() => {
                      inputRef.current?.focus();
                      setError(undefined);
                    }}
                    onKeyDown={(event) => {
                      event.stopPropagation();
                      if (event.key === "Escape") {
                        event.preventDefault();
                        cancel();
                      }
                      if (event.key === "Tab" && event.shiftKey) {
                        event.preventDefault();
                        inputRef.current?.focus();
                      }
                    }}
                  />
                </Flex>
              </Popover.Content>
            </Popover.Positioner>
          </Portal>
        </Popover.Root>
      )}
    </Flex>
  );
};
