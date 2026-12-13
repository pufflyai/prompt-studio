import { Button, Dialog, HStack, Link, Portal } from "@chakra-ui/react";
import { GitPullRequest } from "lucide-react";
import { useState } from "react";

const links = /\[([^\]\n]+)\]\((https:\/\/[^\s)]+|#drafts)\)/g;
export const plainText = (text: string) => text.replace(links, "$1");
function Drafts({ label }: { label: string }) {
  const [open, show] = useState(false);
  return (
    <Dialog.Root open={open} onOpenChange={(e) => show(e.open)}>
      <Dialog.Trigger asChild>
        <Link as="button" variant="underline" title="What is a draft?">
          {label}
        </Link>
      </Dialog.Trigger>
      <Portal>
        <Dialog.Backdrop />
        <Dialog.Positioner>
          <Dialog.Content>
            <Dialog.Header>
              <Dialog.Title>What is a draft?</Dialog.Title>
            </Dialog.Header>
            <Dialog.Body>
              A draft is unfinished work saved before you submit it. For example, closing the rule editor saves what you
              typed so you can finish it later. Hiding a draft keeps that work available in the archive.
            </Dialog.Body>
            <Dialog.Footer>
              <Button size="sm" onClick={() => show(false)}>
                Close
              </Button>
            </Dialog.Footer>
          </Dialog.Content>
        </Dialog.Positioner>
      </Portal>
    </Dialog.Root>
  );
}
export function LinkedText({ text }: { text: string }) {
  const parts = text.split(links);
  return (
    <>
      {parts.map((part, index) => {
        if (index % 3 === 0) return part;
        if (index % 3 === 2) return null;
        const url = parts[index + 1];
        if (url === "#drafts") return <Drafts key={index} label={part} />;
        return (
          <Link key={index} href={url} target="_blank" rel="noopener noreferrer" variant="underline">
            {part}
          </Link>
        );
      })}
    </>
  );
}
export function PullRequests({ urls }: { urls?: string[] }) {
  if (!urls?.length) return null;
  return (
    <HStack flexWrap="wrap" textStyle="label/S/medium">
      {[...new Set(urls)].map((url) => (
        <Link key={url} href={url} target="_blank" rel="noopener noreferrer">
          <GitPullRequest size={14} />
          Related pull request #{url.split("/pull/")[1]?.replace("/", "")}
        </Link>
      ))}
    </HStack>
  );
}
