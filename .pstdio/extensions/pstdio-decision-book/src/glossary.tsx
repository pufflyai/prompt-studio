import { Stack, Text } from "@chakra-ui/react";
import { ScrollArea } from "@pstdio/ui";
import { useEffect, useRef } from "react";

const terms = [
  ["Agent", "Software that follows instructions in a session and can use tools to work on a project."],
  ["Amendment", "A proposed addition, edit, move or removal of a rule. Review it in Pending changes."],
  [
    "Canvas",
    "An interactive preview of a proposed design. Open it to try the interaction before accepting a visual idea.",
  ],
  [
    "Conflict",
    "A mismatch between an implementation and a decision, or between two accepted decisions. A competing idea is flagged in Ideas.",
  ],
  [
    "Decision",
    "An accepted idea. A workspace decision records a choice. A change to a versioned rule takes effect in the shared book when merged.",
  ],
  ["Draft", "Unfinished work saved for later review."],
  ["Extension", "A tool that adds views, commands or resources to Prompt Studio."],
  ["Idea", "A proposed choice. Accepting it makes it a decision and keeps its history."],
  ["Implementation", "The behavior delivered by a change. Evidence describes what happened in a particular revision."],
  ["Project", "A collection of files, workspaces, sessions and tools for a shared goal."],
  ["Rule", "A versioned entry in the book. RB identifies core rules and RBE identifies extension rules."],
  ["Session", "A conversation with an agent about work in a particular workspace."],
  ["Tradeoff", "A benefit weighed against a cost or limitation of a choice."],
  ["Workspace", "The project folder or working copy where a session runs and changes are made."],
] as const;
export const termsFor = (text: string) =>
  terms.filter(([name]) => new RegExp(`\\b${name}(?:s|es)?\\b`, "i").test(text)).map(([name]) => name);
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
