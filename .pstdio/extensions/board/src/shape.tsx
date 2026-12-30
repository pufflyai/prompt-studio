import { Box, Flex, IconButton, Textarea, useSlotRecipe } from "@chakra-ui/react";
import { psTheme } from "@pstdio/ui";
import { Copy, Pencil, Trash2 } from "lucide-react";
import { type PointerEvent, useRef } from "react";
import { type Action, type Change, colors, corners, type Shape } from "./model";
import { Tool } from "./tools";

const fills = {
  Paper: "white",
  Lemon: "yellow.200",
  Sky: "blue.200",
  Mint: "green.200",
  Rose: "pink.200",
  Lilac: "purple.200",
};
const Glyph = (props: { item: Shape }) => {
  const { item } = props;
  const style = {
    fill: "currentColor",
    stroke: psTheme.token("colors.gray.700"),
    strokeWidth: psTheme.token("borderWidths.selection"),
    vectorEffect: "non-scaling-stroke",
  };
  const line = item.kind === "Arrow" || item.kind === "Line";
  return (
    <Box
      as="svg"
      aria-hidden
      width="full"
      height="full"
      position="absolute"
      color={fills[item.color]}
      inset="0"
      pointerEvents="none"
      {...{ viewBox: "0 0 100 100", preserveAspectRatio: "none" }}
    >
      {item.kind === "Rectangle" && <rect x="0" y="0" width="100" height="100" {...style} />}
      {item.kind === "Note" && <rect x="0" y="0" width="100" height="100" rx="2" fill="currentColor" />}
      {item.kind === "Ellipse" && <ellipse cx="50" cy="50" rx="49" ry="49" {...style} />}
      {item.kind === "Diamond" && <polygon points="50,1 99,50 50,99 1,50" {...style} />}
      {item.kind === "Triangle" && <polygon points="50,1 99,99 1,99" {...style} />}
      {line && (
        <path
          {...style}
          strokeWidth={psTheme.token("borderWidths.liveOutline")}
          fill="none"
          d={item.kind === "Arrow" ? "M1 88 L98 12 M86 9 L98 12 L97 43" : "M1 88 L98 12"}
        />
      )}
    </Box>
  );
};
interface Props {
  item: Shape;
  selected: boolean;
  editing: boolean;
  hand: boolean;
  begin: (e: PointerEvent, item: Shape, action: Action) => void;
  edit: (enabled: boolean) => void;
  save: (change: Change) => void;
}
export function ShapeView(props: Props) {
  const { item, selected, editing, hand, begin, edit, save } = props;
  const marks = useSlotRecipe({ key: "liveBoardMarks" })();
  const canceled = useRef(false);
  const original = useRef("");
  if (!editing) canceled.current = false;
  const start = () => {
    canceled.current = false;
    edit(true);
  };
  return (
    <Box
      position="absolute"
      style={{ left: item.x, top: item.y, width: item.width, height: item.height }}
      pointerEvents={hand ? "none" : "auto"}
      data-canvas-control
      touchAction="none"
      zIndex={selected ? 1 : 0}
    >
      <Flex
        role="button"
        aria-label={item.text || item.kind}
        tabIndex={0}
        align="center"
        justify="center"
        width="full"
        height="full"
        position="relative"
        cursor="move"
        userSelect="none"
        bg={item.kind === "Text" ? fills[item.color] : undefined}
        color="gray.900"
        shadow={item.kind === "Note" ? "md" : undefined}
        onPointerDown={(e) => {
          if (!editing) begin(e, item, "move");
        }}
        onDoubleClick={start}
        onKeyDown={(e) => {
          if (!editing && e.key === "Enter") start();
        }}
      >
        <Glyph item={item} />
        {editing ? (
          <Textarea
            aria-label="Shape text"
            autoFocus
            defaultValue={item.text}
            onFocus={(e) => {
              original.current = e.currentTarget.value;
            }}
            maxLength={512}
            resize="none"
            bg="white"
            color="gray.900"
            height="full"
            zIndex={1}
            onKeyDown={(e) => {
              e.stopPropagation();
              if (e.key === "Escape") canceled.current = true;
              if (e.key === "Escape" || (e.key === "Enter" && !e.shiftKey)) e.currentTarget.blur();
            }}
            onBlur={(e) => {
              edit(false);
              if (!canceled.current && e.target.value !== original.current && e.target.value !== item.text)
                save({ id: item.id, patch: { text: e.target.value } });
            }}
          />
        ) : (
          <Box
            position="relative"
            textAlign="center"
            px="sm"
            overflow="hidden"
            whiteSpace="pre-wrap"
            overflowWrap="anywhere"
            maxHeight="full"
            textStyle="body-sm"
          >
            {item.text}
          </Box>
        )}
      </Flex>
      {selected && !editing && (
        <>
          <Box css={marks.outline} inset="0" pointerEvents="none" />
          {corners.map((corner) => (
            <Box
              key={corner}
              position="absolute"
              boxSize="3"
              bg="white"
              borderRadius="xs"
              borderColor="border.accent"
              borderWidth="liveOutline"
              style={{
                cursor: `${corner}-resize`,
                left: corner.endsWith("w") ? 0 : "100%",
                top: corner.startsWith("n") ? 0 : "100%",
                transform: "translate(-50%,-50%)",
              }}
              data-resize={corner}
              onPointerDown={(e) => begin(e, item, corner)}
            />
          ))}
        </>
      )}
    </Box>
  );
}
interface OptionsProps {
  item: Shape;
  left: number;
  top: number;
  save: Props["save"];
  edit: () => void;
  duplicate: () => void;
  remove: () => void;
}
export function Options(props: OptionsProps) {
  const { item, left, top, save, edit, duplicate, remove } = props;
  return (
    <Flex
      data-canvas-control
      data-board-revision=""
      bg="bg"
      shadow="md"
      borderWidth="selection"
      position="absolute"
      borderRadius="lg"
      align="center"
      p="xs"
      gap="2xs"
      zIndex="3"
      style={{ left: `clamp(4px, ${left - 129}px, 100% - 266px)`, top: `clamp(58px, ${top - 62}px, 100% - 120px)` }}
    >
      {colors.map((color) => (
        <IconButton
          key={color}
          aria-label={color}
          title={color}
          aria-pressed={item.color === color}
          size="2xs"
          minW="5"
          boxSize="5"
          bg={fills[color]}
          borderWidth={item.color === color ? "liveOutline" : "selection"}
          borderColor={item.color === color ? "border.accent" : "border"}
          borderRadius="full"
          onClick={() => save({ id: item.id, patch: { color } })}
        />
      ))}
      <Tool label="Edit text" icon={Pencil} click={edit} />
      <Tool label="Duplicate" icon={Copy} click={duplicate} />
      <Tool label="Delete" icon={Trash2} click={remove} />
    </Flex>
  );
}
