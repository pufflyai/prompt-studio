import { Button, HStack, IconButton, Text } from "@chakra-ui/react";
import { Tooltip } from "@pstdio/ui";
import { Check, MessageCircle, SkipForward, Trash2 } from "lucide-react";
import { useState } from "react";
import type { Props } from "./decision-card";
import { pendingEvidence } from "./decisions";

export function ReviewFooter(props: Props & { preview: string; check: () => Promise<boolean> }) {
  const { item, skip, chat, change, busy, preview, check, count } = props;
  const [confirm, set] = useState<"accept" | "verify" | "reopen" | "discard">();
  const idea = item.stage === "idea";
  const evidence = pendingEvidence(item);
  const p = item.proposal;
  const accept = async () => {
    if (item.canonical) return chat?.(item, "Propose accepting this idea by changing its rule status to accepted.");
    if (p?.canvas && !preview && !(await check())) return;
    if (p?.canvas || (idea && p?.conflict)) set(idea ? "accept" : "verify");
    else await change(item, { type: idea ? "approve" : "verify" });
  };
  const submit = () => {
    if (confirm === "discard" || confirm === "reopen") return change(item, { type: confirm });
    if (confirm === "verify") return change(item, { type: "verify", preview: preview || undefined });
    return change(item, {
      type: "approve",
      preview: preview || undefined,
      replace: !!p?.conflict,
      draftAmendment: !!p?.conflict,
    });
  };
  const discard = () => {
    if (item.canonical)
      return chat?.(
        item,
        "Propose discarding this entry. Stage a removal with incoming reference updates and leave the working book unchanged.",
      );
    set("discard");
  };
  const labels = {
    accept: "Confirm acceptance",
    verify: "Confirm verification",
    reopen: "Reopen as idea",
    discard: "Discard",
  };
  const messages = {
    accept: p?.conflict
      ? "Accept this idea and draft the rule change for review?"
      : "Accept this idea after reviewing its Canvas?",
    verify: "Does the implementation match the reviewed design?",
    reopen: "Withdraw acceptance and keep the review history?",
    discard: "Discard this entry and retain its history?",
  };
  const archived = item.stage === "discarded";
  return (
    <HStack
      as="footer"
      flexShrink={0}
      borderTopWidth="1px"
      borderColor="border.subtle"
      px="md"
      py="sm"
      gap="xs"
      flexWrap="wrap"
    >
      {confirm ? (
        <>
          <Text flex="1" minW="32" textStyle="paragraph/S/regular">
            {messages[confirm]}
          </Text>
          <Button size="sm" variant="ghost" disabled={busy} onClick={() => set(undefined)}>
            Cancel
          </Button>
          <Button size="sm" variant={confirm === "discard" ? "destructive" : "solid"} disabled={busy} onClick={submit}>
            {labels[confirm]}
          </Button>
        </>
      ) : (
        <>
          {archived ? (
            <Button size="sm" variant="outline" disabled={busy} onClick={() => change(item, { type: "restore" })}>
              Restore
            </Button>
          ) : (
            <Button size="sm" variant="destructive" disabled={busy} onClick={discard}>
              <Trash2 />
              Discard
            </Button>
          )}
          {count !== undefined && (
            <Text textStyle="label/S/regular" color="fg.muted">
              {count} remaining
            </Text>
          )}
          <HStack ml="auto" flexWrap="wrap" gap="xs">
            {skip && (
              <Button size="sm" variant="ghost" onClick={skip} disabled={busy}>
                <SkipForward />
                Skip
              </Button>
            )}
            {chat && (
              <Tooltip content="Discuss in chat">
                <IconButton
                  aria-label="Discuss in chat"
                  size="sm"
                  variant="outline"
                  disabled={busy}
                  onClick={() => chat(item, "Help me revisit this entry.")}
                >
                  <MessageCircle />
                </IconButton>
              </Tooltip>
            )}
            {!archived && count === undefined && (
              <>
                {!idea && p?.canvas && (
                  <Button variant="ghost" size="sm" disabled={busy} onClick={() => set("reopen")}>
                    Reopen for design review
                  </Button>
                )}
                {evidence && chat && (
                  <Button
                    variant="ghost"
                    size="sm"
                    disabled={busy}
                    onClick={() =>
                      chat(
                        item,
                        "Review the implementation evidence. Record any mismatch with a fix event and describe the correction.",
                      )
                    }
                  >
                    Request fix
                  </Button>
                )}
                {(idea || evidence) && (
                  <Button size="sm" disabled={busy} onClick={accept}>
                    <Check />
                    {idea ? "Accept" : "Verify"}
                  </Button>
                )}
              </>
            )}
          </HStack>
        </>
      )}
    </HStack>
  );
}
