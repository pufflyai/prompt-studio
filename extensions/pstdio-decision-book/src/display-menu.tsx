import { Button, HStack, Menu, Text } from "@chakra-ui/react";
import { Check, ChevronDown } from "lucide-react";

interface Props<T extends string> {
  label: string;
  options: readonly T[];
  value: T;
  select: (value: T) => void;
}
export function DisplayMenu<T extends string>({ label, options, value, select }: Props<T>) {
  return (
    // The menu stays inside the display settings, so choosing an option does not count as clicking away.
    <Menu.Root positioning={{ strategy: "fixed", placement: "bottom-end" }}>
      <Menu.Trigger asChild>
        <Button size="xs" variant="ghost" w="full" gap="xs">
          {label}
          <Text ml="auto" color="fg.muted">
            {value}
          </Text>
          <ChevronDown />
        </Button>
      </Menu.Trigger>
      <Menu.Positioner>
        <Menu.Content>
          {options.map((name) => (
            <Menu.Item key={name} value={name} onClick={() => select(name)}>
              <HStack w="full" justify="space-between">
                {name}
                {name === value && <Check size={14} aria-label="Selected" />}
              </HStack>
            </Menu.Item>
          ))}
        </Menu.Content>
      </Menu.Positioner>
    </Menu.Root>
  );
}
