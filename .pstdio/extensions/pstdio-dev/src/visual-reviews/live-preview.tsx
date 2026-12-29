import { Button, HStack, Text } from "@chakra-ui/react";
import { useEffect, useState } from "react";

interface Props {
  expiresAt: string;
  onOpen: () => Promise<void>;
}

export const LivePreview = (props: Props) => {
  const { expiresAt, onOpen } = props;
  const [expired, setExpired] = useState(false);
  const [opening, setOpening] = useState(false);
  const [failed, setFailed] = useState(false);
  const deadline = Date.parse(expiresAt);
  useEffect(() => {
    const timer = window.setTimeout(() => setExpired(true), Math.max(0, deadline - Date.now()));
    return () => window.clearTimeout(timer);
  }, [deadline]);

  if (expired || Date.now() >= deadline)
    return (
      <Text textStyle="label/S/regular" color="fg.muted">
        Preview expired
      </Text>
    );

  const open = async () => {
    if (Date.now() >= deadline) return setExpired(true);
    setOpening(true);
    setFailed(false);
    try {
      await onOpen();
    } catch {
      setFailed(true);
    } finally {
      setOpening(false);
    }
  };

  return (
    <HStack gap="xs" wrap="wrap">
      {failed && (
        <Text role="alert" textStyle="label/S/regular" color="fg.error">
          Could not open preview. Try again.
        </Text>
      )}
      <Button
        size="xs"
        variant="outline"
        loading={opening}
        onClick={open}
        title={`Available until ${new Date(deadline).toLocaleString()}`}
      >
        Open preview ↗
      </Button>
    </HStack>
  );
};
