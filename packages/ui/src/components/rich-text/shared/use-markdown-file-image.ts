import { useContext, useEffect, useState } from "react";
import { MarkdownImageFilesContext, markdownImageFileTypes } from "./markdown-image-files";

export const useMarkdownFileImage = (source: string, direct: string | null) => {
  const files = useContext(MarkdownImageFilesContext);
  const [attempt, setAttempt] = useState(0);
  const [loaded, setLoaded] = useState<{ source: string; files: typeof files; attempt: number; url: string | null }>();

  useEffect(() => {
    if (direct || !files) return;
    const controller = new AbortController();
    let url: string | undefined;
    void files
      .read(source, controller.signal)
      .then((blob) => {
        if (controller.signal.aborted || !blob || !markdownImageFileTypes.includes(blob.type)) return;
        url = URL.createObjectURL(blob);
        setLoaded({ source, files, attempt, url });
      })
      .catch(() => {
        if (!controller.signal.aborted) setLoaded({ source, files, attempt, url: null });
      });
    return () => {
      controller.abort();
      if (url) URL.revokeObjectURL(url);
    };
  }, [attempt, direct, files, source]);

  const current =
    loaded?.source === source && loaded.files === files && loaded.attempt === attempt ? loaded : undefined;
  return {
    url: current?.url,
    retry: current?.url === null ? () => setAttempt((value) => value + 1) : undefined,
  };
};
