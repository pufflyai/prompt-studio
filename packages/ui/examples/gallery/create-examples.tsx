import { Box, Button, Stack, Text } from "@chakra-ui/react";
import { type CanvasFrame, type CanvasMeta, type CanvasRender, composePreview } from "@pstdio/canvas";
import { type ComponentType, useLayoutEffect, useRef, useState } from "react";
import { SearchableMenu } from "@/components/overlays/searchable-menu";
import { ScrollArea } from "@/components/primitives/scroll-area";

const exampleName = (id: string) =>
  id
    .replace(/([a-z\d])([A-Z])/g, "$1 $2")
    .replace(/([A-Z]+)([A-Z][a-z])/g, "$1 $2")
    .split(/[\s_]+/)
    .filter(Boolean)
    .map((word, index) => (index === 0 ? word : word.toLowerCase()))
    .join(" ");

/**
 * Turns the states of one subject into a single plain component. Each state keeps its own args,
 * render and decorators; only the selected state mounts. With several states, a "Choose example"
 * menu switches between them, so every state stays reachable inside one gallery frame.
 */
export const createExamples = (meta: CanvasMeta, states: Record<string, CanvasFrame | CanvasRender>) => {
  const examples = Object.entries(states).map(([id, state]) => ({
    id,
    label: (typeof state === "object" && state.name) || exampleName(id),
    ...composePreview(state, meta),
  }));
  if (examples.length === 1) return examples[0].Component;
  return function Examples() {
    const [selected, setSelected] = useState(examples[0].id);
    const active = examples.find((example) => example.id === selected)!;
    const { Component } = active;
    const content = useRef<HTMLDivElement>(null);
    const [offset, setOffset] = useState(0);
    // Examples that fill the viewport size themselves with `--gallery-viewport`, the height left
    // below the menu. With plain `100vh` they would grow the frame on every measurement.
    useLayoutEffect(() => {
      const element = content.current!;
      const measure = () => {
        const stack = element.parentElement!;
        const bottom = Number.parseFloat(getComputedStyle(stack).paddingBottom);
        setOffset(element.getBoundingClientRect().top + window.scrollY + bottom);
      };
      measure();
      const observer = new ResizeObserver(measure);
      for (const child of element.parentElement!.children) if (child !== element) observer.observe(child);
      return () => observer.disconnect();
    }, []);
    return (
      <Stack h="full" minH="0" gap="sm" p="sm" style={{ "--gallery-viewport": `calc(100dvh - ${offset}px)` } as never}>
        <Box>
          <SearchableMenu
            trigger={
              <Button variant="outline" aria-label="Choose example">
                {active.label}
              </Button>
            }
            items={examples.map((example) => ({
              id: example.id,
              label: example.label,
              isSelected: example.id === selected,
              onSelect: () => setSelected(example.id),
            }))}
            searchPlaceholder="Find example"
            emptyState="No examples found"
          />
        </Box>
        {active.description && <Text textStyle="paragraph/S/regular">{active.description}</Text>}
        <ScrollArea ref={content} flex="1" minH="0">
          <Component key={active.id} />
        </ScrollArea>
      </Stack>
    );
  };
};

/**
 * One component per state, for states that each need their own frame: an open modal dialog hides
 * the example menu, and a draft must not reach a sibling state.
 */
export const createExampleFrames = <Key extends string>(
  meta: CanvasMeta,
  states: Record<Key, CanvasFrame | CanvasRender>,
) =>
  Object.fromEntries(
    Object.entries<CanvasFrame | CanvasRender>(states).map(([key, state]) => [
      key,
      createExamples(meta, { [key]: state }),
    ]),
  ) as Record<Key, ComponentType>;
