import { Box, HStack, Progress, Stack, Text } from "@chakra-ui/react";
import { ScrollArea } from "@pstdio/ui";
import { AltitudeChart } from "./altitude-chart";
import { clockTime, type PlannedTarget, statusAttribute } from "./data";

export const TargetDetail = ({ target }: { target: PlannedTarget }) => {
  const status = statusAttribute.type.options.find(({ value }) => value === target.status)?.label;
  const facts = [
    ["Status", status],
    ["Constellation", target.constellation],
    ["Highest", `${clockTime(target.transit)}, ${target.peakAltitude}°`],
    ["Exposure", `${target.exposure}s, ${target.filter}`],
  ];
  return (
    <ScrollArea h="full">
      <Stack gap="lg" p="lg" maxW="4xl" mx="auto">
        <Box>
          <Text color="fg.muted" textStyle="label/M/regular">
            {target.id.toUpperCase()} · {target.kind}
          </Text>
          <Text as="h1" textStyle="heading/L">
            {target.name}
          </Text>
        </Box>
        <AltitudeChart target={target} height="220px" axis />
        <HStack gap="xl" wrap="wrap" align="start">
          {facts.map(([label, value]) => (
            <Box key={label}>
              <Text color="fg.muted" textStyle="label/S/regular">
                {label}
              </Text>
              <Text textStyle="label/M/medium">{value}</Text>
            </Box>
          ))}
        </HStack>
        <Progress.Root value={(target.frames / target.goal) * 100} size="sm" colorPalette="blue">
          <Progress.Label textStyle="label/M/regular">
            {target.frames} of {target.goal} frames
          </Progress.Label>
          <Progress.Track mt="xs">
            <Progress.Range />
          </Progress.Track>
        </Progress.Root>
      </Stack>
    </ScrollArea>
  );
};
