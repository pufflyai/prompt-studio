import { Button, Image, Stack, Text } from "@chakra-ui/react";
import { useCommandQuery } from "@pstdio/sdk/extensions/react";
import { EmptyState } from "@pstdio/ui";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";
import { useBenchmarks, useOpenLink } from "../webview/client";
import { createView } from "../webview/create-view";
import { reviewsChanged } from "./events";
import { Gallery } from "./gallery";
import type { Decision, Review } from "./types";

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

const Screenshot = ({ hash, label, zoom }: { hash: string; label: string; zoom: boolean }) => {
  const { client } = useBenchmarks();
  const image = useCommandQuery({
    queryKey: ["review-image", hash],
    command: () => client.commands["visual-reviews.image"]({ hash }),
  });
  if (image.error) return <Failure error={image.error.message} retry={() => void image.refetch()} />;
  if (!image.data) return <EmptyState title="Loading screenshot…" />;
  return (
    <Image
      src={image.data}
      alt={label}
      maxW={zoom ? "none" : "full"}
      h={zoom ? "auto" : "full"}
      w={zoom ? "auto" : "full"}
      objectFit="contain"
    />
  );
};

const queryKey = ["visual-reviews"];
const VisualReviews = () => {
  const { client } = useBenchmarks();
  const open = useOpenLink();
  const cache = useQueryClient();
  const list = useCommandQuery({ queryKey, command: () => client.commands["visual-reviews.list"]() });
  useEffect(
    () => client.events.subscribe(reviewsChanged, () => void cache.invalidateQueries({ queryKey })),
    [client, cache],
  );
  const decision = useMutation({
    mutationFn: ({ review, choice }: { review: Review; choice: Decision }) =>
      client.commands["visual-reviews.decide"]({
        fingerprint: review.fingerprint,
        revision: review.revision,
        status: choice.status,
        comment: choice.status === "rejected" ? choice.comment : undefined,
      }),
    onSuccess: () => cache.invalidateQueries({ queryKey }),
  });
  const refresh = () => void list.refetch();
  if (list.error) return <Failure error={list.error.message} retry={refresh} />;
  if (!list.data) return <EmptyState title="Loading visual reviews…" />;
  return (
    <Gallery
      reviews={list.data}
      saving={decision.isPending}
      onRefresh={refresh}
      onOpen={open}
      renderImage={(hash, label, zoom) => <Screenshot hash={hash} label={label} zoom={zoom} />}
      onSave={async (review, choice) => {
        await decision.mutateAsync({ review, choice });
      }}
    />
  );
};

export default createView(VisualReviews);
