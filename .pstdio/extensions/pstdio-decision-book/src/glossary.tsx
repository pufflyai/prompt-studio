import { Stack, Text } from "@chakra-ui/react";
import { ScrollArea } from "@pstdio/ui";
import { useEffect, useRef } from "react";
import { terms } from "./terms";
export function Glossary({ term }: { term?: string }) {
  const active = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (term) active.current?.scrollIntoView({ block: "center" });
  }, [term]);
  return (
    <ScrollArea flex="1" minH="0" contentProps={{ w: "full" }}>
      <Stack gap="xs" maxW="3xl" mx="auto" p="md" as="dl">
        {terms.map(([name, definition]) => (
          <Stack
            key={name}
            ref={name === term ? active : undefined}
            gap="xs"
            p="md"
            borderRadius="md"
            bg={name === term ? "bg.muted" : undefined}
          >
            <Text as="dt" textStyle="label/L/medium">
              {name}
            </Text>
            <Text as="dd" textStyle="paragraph/M/regular" color="fg.muted">
              {definition}
            </Text>
          </Stack>
        ))}
      </Stack>
    </ScrollArea>
  );
}
