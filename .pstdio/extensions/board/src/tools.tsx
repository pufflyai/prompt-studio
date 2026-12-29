import { Box, Flex, Icon, IconButton, Input, Text } from "@chakra-ui/react";
import { EmptyState } from "@pstdio/ui";
import {
  ArrowUpRight,
  Circle,
  Diamond,
  Hand,
  type LucideIcon,
  Minus,
  MousePointer2,
  Search,
  Shapes,
  Square,
  StickyNote,
  Triangle,
  Type,
  X,
} from "lucide-react";
import { useState } from "react";
import { type Kind, kinds } from "./model";

const icons = {
  Rectangle: Square,
  Ellipse: Circle,
  Diamond,
  Triangle,
  Note: StickyNote,
  Text: Type,
  Arrow: ArrowUpRight,
  Line: Minus,
};
interface ToolProps {
  label: string;
  icon: LucideIcon;
  active?: boolean;
  click: () => void;
}
export function Tool(props: ToolProps) {
  const { label, icon, click, active } = props;
  return (
    <IconButton
      title={label}
      aria-label={label}
      aria-pressed={active}
      onClick={click}
      size="sm"
      borderRadius="md"
      variant={active ? "solid" : "ghost"}
      colorPalette={active ? "purple" : "gray"}
    >
      <Icon as={icon} boxSize="4" />
    </IconButton>
  );
}
interface ToolsProps {
  add: (kind: Kind) => void;
  hand: boolean;
  pan: (enabled: boolean) => void;
}
export function Tools(props: ToolsProps) {
  const { add, hand, pan } = props;
  const [library, show] = useState(false);
  const [search, filter] = useState("");
  const choices = kinds.filter((k) => k.toLowerCase().includes(search.trim().toLowerCase()));
  const place = (kind: Kind) => {
    add(kind);
    show(false);
    filter("");
  };
  return (
    <>
      {library && (
        <Box
          data-canvas-control
          data-board-revision=""
          position="absolute"
          left="sm"
          top="16"
          width="min(226px,92%)"
          bg="bg"
          borderWidth="selection"
          borderRadius="xl"
          shadow="md"
          p="sm"
          zIndex="5"
        >
          <Flex align="center" justify="space-between">
            <Text textStyle="body-sm" fontWeight="semibold">
              Shapes
            </Text>
            <Tool label="Close shapes" icon={X} click={() => show(false)} />
          </Flex>
          <Flex align="center" bg="bg.muted" borderRadius="md" px="xs" my="xs">
            <Icon as={Search} color="fg.muted" boxSize="4" />
            <Input
              aria-label="Search shapes"
              placeholder="Search shapes"
              size="sm"
              variant="subtle"
              value={search}
              onChange={(e) => filter(e.target.value)}
            />
          </Flex>
          {!choices.length && <EmptyState title="No matching shapes" />}
          <Box display="grid" gridTemplateColumns="repeat(4,1fr)" gap="xs" py="xs">
            {choices.map((kind) => (
              <Tool key={kind} label={kind} icon={icons[kind]} click={() => place(kind)} />
            ))}
          </Box>
        </Box>
      )}
      <Flex
        data-canvas-control
        data-board-revision=""
        position="absolute"
        left="50%"
        transform="translateX(-50%)"
        bottom={{ base: "16", md: "4" }}
        bg="bg"
        borderWidth="selection"
        borderRadius="xl"
        shadow="md"
        zIndex="4"
        gap="2xs"
        p="xs"
      >
        <Tool
          label="Select"
          icon={MousePointer2}
          active={!hand && !library}
          click={() => {
            pan(false);
            show(false);
          }}
        />
        <Tool
          label="Pan"
          icon={Hand}
          active={hand}
          click={() => {
            pan(true);
            show(false);
          }}
        />
        <Box borderLeftWidth="selection" mx="2xs" />
        <Tool label="Shapes" icon={Shapes} active={library} click={() => show(!library)} />
        {(["Note", "Text", "Arrow"] as const).map((kind) => (
          <Tool key={kind} label={`Add ${kind}`} icon={icons[kind]} click={() => place(kind)} />
        ))}
      </Flex>
    </>
  );
}
