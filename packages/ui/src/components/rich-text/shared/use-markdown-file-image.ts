import { useContext, useEffect, useState } from "react";
import { MarkdownImageFilesContext, markdownImageFileTypes } from "./markdown-image-files";

export const useMarkdownFileImage = (source: string, direct: string | null) => {
  const files = useContext(MarkdownImageFilesContext);
  const [loaded, setLoaded] = useState<{ source: string; files: typeof files; url: string }>();

  useEffect(() => {
    if (direct || !files) return;
    const controller = new AbortController();
    let url: string | undefined;
    void files
      .read(source, controller.signal)
      .then((blob) => {
        if (controller.signal.aborted || !blob || !markdownImageFileTypes.includes(blob.type)) return;
        url = URL.createObjectURL(blob);
        setLoaded({ source, files, url });
      })
      .catch(() => {});
    return () => {
      controller.abort();
      if (url) URL.revokeObjectURL(url);
    };
  }, [direct, files, source]);

  return loaded?.source === source && loaded.files === files ? loaded.url : null;
};
