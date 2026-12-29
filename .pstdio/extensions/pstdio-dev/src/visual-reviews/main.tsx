import { Button, Image, Stack, Text } from "@chakra-ui/react";
import { useCommandQuery } from "@pstdio/sdk/extensions/react";
import { LoadingState } from "@pstdio/ui";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { useBenchmarks, useOpenLink } from "../webview/client";
import { createView } from "../webview/create-view";
import { reviewsChanged } from "./events";
import { Gallery } from "./gallery";
import type { Decision, Review, ScreenshotProps } from "./types";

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
  const { hash, label, onReady } = props;
  const [broken, setBroken] = useState(false);
  const { client } = useBenchmarks();
  const image = useCommandQuery({
    queryKey: ["review-image", hash],
    command: () => client.commands["visual-reviews.image"]({ hash }),
  });
  useEffect(() => {
    if (image.error || !image.data) onReady("");
  }, [image.data, image.error, onReady]);
  if (image.error || broken)
    return (
      <Failure
        error={image.error?.message ?? "Could not display the screenshot. Import the gallery again if this persists."}
        retry={() => {
          setBroken(false);
          void image.refetch();
        }}
      />
    );
  if (!image.data) return <LoadingState title="Loading screenshot…" />;
  return (
    <Image
      src={image.data}
      onLoad={() => onReady(hash)}
      onError={() => {
        onReady("");
        setBroken(true);
      }}
      alt={label}
      maxW="full"
      h="full"
      w="full"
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
    onSettled: () => cache.invalidateQueries({ queryKey }),
  });
  const refresh = () => void list.refetch();
  if (list.error && !list.data) return <Failure error={list.error.message} retry={refresh} />;
  if (!list.data) return <LoadingState title="Loading visual reviews…" />;
  return (
    <Gallery
      reviews={list.data}
      refreshError={list.error}
      saving={decision.isPending}
      onRefresh={refresh}
      onOpen={open}
      onPreview={async ({ fingerprint }) => {
        try {
          await client.commands["visual-reviews.open-preview"]({ fingerprint });
        } catch (error) {
          refresh();
          throw error;
        }
      }}
      Screenshot={Screenshot}
      onSave={async (review, choice) => {
        await decision.mutateAsync({ review, choice });
      }}
    />
  );
};

export default createView(VisualReviews);
