import { Button, Flex, Stack, Text } from "@chakra-ui/react";
import { reviewPageSize } from "../../data/review-request-types";
import { PlannerReadError } from "../planner-read-error";
import type { ReviewViewProps } from "../review-view";

export function RequestWindowControls(props: {
  result?: { total: number; hasNext: boolean };
  previous?: { total: number; hasNext: boolean };
  loading?: boolean;
  error?: Error;
  retry?: () => void;
  t?: ReviewViewProps["t"];
  offset: number;
  move: (offset: number) => void;
}) {
  const { offset, move, loading, t } = props;
  const result = props.result ?? props.previous;
  const notice = <PlannerReadError error={props.error} retry={props.retry ?? (() => {})} />;
  if (!result || (result.total <= reviewPageSize && !offset)) return notice;
  const first = offset + 1;
  const last = Math.min(offset + reviewPageSize, result.total);
  return (
    <Stack gap="sm">
      {notice}
      <Flex align="center" gap="sm" wrap="wrap">
        <Button
          size="xs"
          variant="outline"
          disabled={loading || !offset}
          onClick={() => move(Math.max(0, offset - reviewPageSize))}
        >
          {t?.("requests.previousPage", "Previous") ?? "Previous"}
        </Button>
        <Text textStyle="label/S/regular">
          {t?.("requests.pageRange", "{{first}}–{{last}} of {{total}}", { first, last, total: result.total }) ??
            `${first}–${last} of ${result.total}`}
        </Text>
        <Button
          size="xs"
          variant="outline"
          disabled={loading || !result.hasNext}
          onClick={() => move(offset + reviewPageSize)}
        >
          {t?.("requests.nextPage", "Next") ?? "Next"}
        </Button>
      </Flex>
    </Stack>
  );
}
