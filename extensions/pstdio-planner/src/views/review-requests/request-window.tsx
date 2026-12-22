import { Button, Flex, Stack, Text } from "@chakra-ui/react";
import { PlannerReadError } from "../../views/planner-read-error";

export function RequestWindowControls(props: {
  result?: { total: number; hasNext: boolean };
  previous?: { total: number; hasNext: boolean };
  loading?: boolean;
  error?: Error;
  retry?: () => void;
  offset: number;
  move: (offset: number) => void;
}) {
  const { offset, move, loading } = props;
  const result = props.result ?? props.previous;
  const notice = <PlannerReadError error={props.error} retry={props.retry ?? (() => {})} />;
  if (!result || (result.total <= 25 && !offset)) return notice;
  return (
    <Stack gap="sm">
      {notice}
      <Flex align="center" gap="sm">
        <Button
          size="xs"
          variant="outline"
          disabled={loading || !offset}
          onClick={() => move(Math.max(0, offset - 25))}
        >
          Previous
        </Button>
        <Text textStyle="label/S/regular">
          {offset + 1}–{Math.min(offset + 25, result.total)} of {result.total}
        </Text>
        <Button size="xs" variant="outline" disabled={loading || !result.hasNext} onClick={() => move(offset + 25)}>
          Next
        </Button>
      </Flex>
    </Stack>
  );
}
