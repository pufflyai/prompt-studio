import { Button, Stack, Text } from "@chakra-ui/react";
import { eventRef } from "@pstdio/sdk/extensions";
import { useCommandQuery } from "@pstdio/sdk/extensions/react";
import { LoadingState } from "@pstdio/ui";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { useBenchmarks, useOpenLink } from "../webview/client";
import { createView } from "../webview/create-view";
import { reviewsChanged } from "./events";
import { Gallery, type Problem } from "./gallery";
import { ScreenshotImage } from "./review-carousel";
import type { Decision, RequestResponse, Review, ScreenshotProps } from "./types";

const Failure = ({ error, retry }: { error: string; retry: () => void }) => (
  <Stack p="md" align="start">
    <Text role="alert" color="fg.error">
      {error}
    </Text>
    <Button size="sm" onClick={retry}>
      Try again
    </Button>
  </Stack>
);

const Screenshot = (props: ScreenshotProps) => {
  const { hash, onReady } = props;
  const [broken, setBroken] = useState(false);
  const { client } = useBenchmarks();
  const image = useCommandQuery({
    queryKey: ["review-image", hash],
    command: () => client.commands["reviews.image"]({ hash }),
  });
  useEffect(() => {
    if (image.error || !image.data) onReady("");
  }, [image.data, image.error, onReady]);
  if (image.error || broken)
    return (
      <Failure
        error={
          image.error?.message ??
          "Could not display the screenshot. Ask the agent to publish the review again if this persists."
        }
        retry={() => {
          setBroken(false);
          void image.refetch();
        }}
      />
    );
  if (!image.data) return <LoadingState title="Loading screenshot…" />;
  return (
    <ScreenshotImage
      {...props}
      src={image.data}
      onError={() => {
        onReady("");
        setBroken(true);
      }}
    />
  );
};

const reviewKey = ["reviews"];
const requestKey = ["review-requests"];
const plannerChanged = eventRef({ extensionId: "pstdio.planner", id: "tickets.changed" });

const Reviews = () => {
  const { client, host } = useBenchmarks();
  const open = useOpenLink();
  const cache = useQueryClient();
  const list = useCommandQuery({ queryKey: reviewKey, command: () => client.commands["reviews.list"]() });
  const waiting = useCommandQuery({ queryKey: requestKey, command: () => client.commands["reviews.decisions"]() });
  useEffect(() => {
    const stops = [
      client.events.subscribe(reviewsChanged, () => void cache.invalidateQueries({ queryKey: reviewKey })),
      client.events.subscribe(plannerChanged, () => void cache.invalidateQueries({ queryKey: requestKey })),
    ];
    return () => {
      for (const stop of stops) stop();
    };
  }, [client, cache]);
  const decision = useMutation({
    mutationFn: ({ review, choice }: { review: Review; choice: Decision }) =>
      client.commands["reviews.decide"]({
        fingerprint: review.fingerprint,
        revision: review.revision,
        status: choice.status,
        comment: "comment" in choice ? choice.comment : undefined,
      }),
    onSettled: () => cache.invalidateQueries({ queryKey: reviewKey }),
  });
  const answer = useMutation({
    mutationFn: ({ requestId, response }: { requestId: string; response: RequestResponse }) =>
      client.commands["reviews.answer"]({ requestId, response }),
    onSettled: () => cache.invalidateQueries({ queryKey: requestKey }),
  });
  const refresh = () => void list.refetch();
  const reload = () => void waiting.refetch();
  if (list.error && !list.data) return <Failure error={list.error.message} retry={refresh} />;
  if (!list.data) return <LoadingState title="Loading reviews…" />;
  const problems: Problem[] = [];
  if (list.error) problems.push({ message: "Could not update reviews", detail: list.error.message, retry: refresh });
  const unreadable = waiting.error?.message ?? waiting.data?.errors.join("\n");
  if (unreadable) problems.push({ message: "Could not load every ticket decision", detail: unreadable, retry: reload });
  return (
    <Gallery
      reviews={list.data}
      requests={waiting.data?.requests ?? []}
      problems={problems}
      saving={decision.isPending || answer.isPending}
      onOpen={open}
      onOpenTicket={({ ticket: { target } }) => {
        if (target) void host.call("navigation.open", { target });
      }}
      onPreview={async ({ fingerprint }) => {
        try {
          await client.commands["reviews.open-preview"]({ fingerprint });
        } catch (error) {
          refresh();
          throw error;
        }
      }}
      Screenshot={Screenshot}
      onSave={async (review, choice) => {
        await decision.mutateAsync({ review, choice });
      }}
      onAnswer={async ({ id }, response) => {
        await answer.mutateAsync({ requestId: id, response });
      }}
    />
  );
};

export default createView(Reviews);
