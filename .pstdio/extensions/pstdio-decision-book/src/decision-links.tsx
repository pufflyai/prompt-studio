import { HStack, Link } from "@chakra-ui/react";
import { GitPullRequest } from "lucide-react";

const links = /\[([^\]\n]+)\]\((https:\/\/[^\s)]+|#drafts)\)/g;
export const plainText = (text: string) => text.replace(links, "$1");
export function LinkedText({ text }: { text: string }) {
  return <>{plainText(text)}</>;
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
