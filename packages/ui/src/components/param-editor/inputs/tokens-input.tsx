import { Box, Flex, TagsInput } from "@chakra-ui/react";
import { useEffect, useState } from "react";
import { Chip } from "../../primitives/chip";
import type { TokensParam } from "../param-editor.types";
import { ParamEditorLabel } from "../param-editor-label";
import { isEmailAddress } from "./email-address";

interface TokensInputProps {
  id: string;
  name: string;
  description?: string;
  defaultValue: string[];
  format?: TokensParam["format"];
  placeholder?: string;
  onChange: (id: string, value: string[]) => void;
  readOnly?: boolean;
  hideLabel?: boolean;
  fullWidth?: boolean;
  size?: "xs" | "sm";
}

/** Several short values in one field. Each becomes a bubble once it is complete. */
export const TokensInput = (props: TokensInputProps) => {
  const { id, name, description, defaultValue, format, onChange, readOnly, hideLabel, fullWidth, size = "sm" } = props;
  const [tokens, setTokens] = useState(defaultValue);
  const saved = JSON.stringify(defaultValue);
  useEffect(() => setTokens(JSON.parse(saved)), [saved]);
  const email = format === "email";
  const label = hideLabel ? null : <ParamEditorLabel name={name} description={description} />;

  const field = readOnly ? (
    <Flex wrap="wrap" gap="2xs">
      {tokens.map((token) => (
        <Chip key={token}>{token}</Chip>
      ))}
    </Flex>
  ) : (
    <TagsInput.Root
      value={tokens}
      onValueChange={({ value }) => {
        setTokens(value);
        onChange(id, value);
      }}
      // An address holds no spaces, so a space also completes it.
      delimiter={email ? /[\s,;]+/ : ","}
      addOnPaste
      blurBehavior="add"
      size={size}
      className="nodrag"
    >
      <TagsInput.Control>
        {tokens.map((token, index) => (
          <TagsInput.Item key={token} index={index} value={token}>
            <TagsInput.ItemPreview data-tag-invalid={email && !isEmailAddress(token) ? "" : undefined}>
              <TagsInput.ItemText>{token}</TagsInput.ItemText>
              <TagsInput.ItemDeleteTrigger />
            </TagsInput.ItemPreview>
            <TagsInput.ItemInput />
          </TagsInput.Item>
        ))}
        <TagsInput.Input
          aria-label={name}
          inputMode={email ? "email" : undefined}
          placeholder={tokens.length ? undefined : (props.placeholder ?? (hideLabel ? name : undefined))}
        />
      </TagsInput.Control>
    </TagsInput.Root>
  );

  if (fullWidth || !label)
    return (
      <Box w="full" minW="0">
        {label ? <Box mb="xs">{label}</Box> : null}
        {field}
      </Box>
    );
  return (
    <Flex align="center" justify="space-between" minH="var(--param-row-height, 2rem)" gap="xs">
      <Box flexShrink={0}>{label}</Box>
      <Box flex="1" minW="0" maxW="12.5rem">
        {field}
      </Box>
    </Flex>
  );
};
