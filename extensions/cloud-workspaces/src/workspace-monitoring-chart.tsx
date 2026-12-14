import { Box, chakra, Flex, Grid, Stack, Text } from "@chakra-ui/react";
import { useState } from "react";
import type { MonitoringClient } from "./workspace-monitoring-client";
import { monitoringFormat, type Translate } from "./workspace-monitoring-ui";

type Bucket = Awaited<ReturnType<MonitoringClient["commands"]["deployed.monitoring-summary"]>>["buckets"][number];

export function CostChart({ buckets, locale, t }: { buckets: Bucket[]; locale: string; t: Translate }) {
  const [index, setIndex] = useState(buckets.length - 1);
  const bucket = buckets[index];
  const format = monitoringFormat(locale, t);
  const max = Math.max(0.01, ...buckets.map(({ costUsd }) => costUsd ?? 0));
  const coverage = (runtime: number) =>
    runtime > 0
      ? t("cloud-workspaces.monitoring-missing-rates", "{{runtime}} without a rate", { runtime: format.hours(runtime) })
      : "";

  return (
    <Stack gap="xs">
      <Grid templateColumns={`repeat(${buckets.length}, minmax(0, 1fr))`} gap="xs" h="3xs" borderBottomWidth="1px">
        {buckets.map(({ from, costUsd, unpricedRuntimeMs }, index) => (
          <chakra.button
            key={from}
            type="button"
            h="full"
            display="flex"
            alignItems="end"
            aria-label={[`${format.date.format(from)} · ${format.money(costUsd)}`, coverage(unpricedRuntimeMs)]
              .filter(Boolean)
              .join(" · ")}
            onFocus={() => setIndex(index)}
            onPointerEnter={() => setIndex(index)}
            onClick={() => setIndex(index)}
          >
            <Box
              w="full"
              h={`${((costUsd ?? 0) / max) * 100}%`}
              minH="1"
              roundedTop="xs"
              bg={unpricedRuntimeMs > 0 ? "fg.muted" : "vis.categorical.2"}
            />
          </chakra.button>
        ))}
      </Grid>
      <Flex justify="space-between" gap="xs" color="fg.muted" textStyle="label/XS/regular">
        <Text>{format.date.format(buckets[0].from)}</Text>
        <Text>{format.date.format(buckets.at(-1)?.to)}</Text>
      </Flex>
      <Text aria-live="polite" textStyle="label/S/regular" color="fg.muted">
        {[
          format.date.formatRange(bucket.from, bucket.to),
          format.money(bucket.costUsd),
          coverage(bucket.unpricedRuntimeMs),
        ]
          .filter(Boolean)
          .join(" · ")}
      </Text>
    </Stack>
  );
}
