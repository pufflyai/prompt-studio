import { Center, chakra, Flex, Spinner } from "@chakra-ui/react";
import { EmptyState, Switch } from "@pstdio/ui";
import { useEffect, useState } from "react";
import type { FileRendererContent } from "../../model";
import { useWorkbenchTranslation } from "../../use-workbench-translation";
import { FileRendererLoading } from "./file-renderer-loading";

interface VideoPreviewProps {
  title: string;
  src?: string;
  seeking?: boolean;
}

export const VideoPreview = (props: VideoPreviewProps) => {
  const { title, src, seeking } = props;
  const { t } = useWorkbenchTranslation();
  const [loop, setLoop] = useState(false);
  const [failed, setFailed] = useState(false);
  const [waiting, setWaiting] = useState(false);
  if (!src || failed)
    return (
      <Center h="full" role="alert">
        <EmptyState title={t("videoUnavailable")} />
      </Center>
    );
  return (
    <Flex direction="column" h="full" minH="0" p="md" pb="xl" gap="sm">
      <Center position="relative" minH="0" flex="1">
        {/* biome-ignore lint/a11y/useMediaCaption: User recordings supply their own embedded tracks. */}
        <chakra.video
          aria-label={title}
          src={src}
          controls
          playsInline
          preload="metadata"
          loop={loop}
          w="full"
          h="full"
          objectFit="contain"
          onSeeking={() => setWaiting(true)}
          onSeeked={() => setWaiting(false)}
          onError={() => setFailed(true)}
        />
        {(waiting || seeking) && <Spinner position="absolute" pointerEvents="none" aria-label={t("loading")} />}
      </Center>
      <Switch alignSelf="start" checked={loop} onCheckedChange={({ checked }) => setLoop(checked)}>
        {t("videoLoop")}
      </Switch>
    </Flex>
  );
};

export const WorkspaceVideo = (props: { content: FileRendererContent; title: string }) => {
  const {
    content: { workspaceMedia, filePath },
    title,
  } = props;
  const [src, setSrc] = useState<string | null>();
  const open = workspaceMedia?.open;
  const id = workspaceMedia?.id;
  useEffect(() => {
    if (!open || !id || !filePath) {
      setSrc(null);
      return;
    }
    const controller = new AbortController();
    const { signal } = controller;
    open(id, filePath, signal).then(
      (url) => {
        if (!signal.aborted) setSrc(url);
      },
      () => {
        if (!signal.aborted) setSrc(null);
      },
    );
    return () => controller.abort();
  }, [open, id, filePath]);
  if (src === undefined) return <FileRendererLoading />;
  return <VideoPreview title={title} src={src ?? undefined} />;
};
