import { Button, Field, Flex, Input } from "@chakra-ui/react";
import { useLexicalComposerContext } from "@lexical/react/LexicalComposerContext";
import { $createParagraphNode, $getNodeByKey, $isParagraphNode, HISTORY_MERGE_TAG } from "lexical";
import { type FormEvent, useState } from "react";
import { handleDialogAcceptShortcut } from "@/components/overlays/dialog-accept-shortcut";
import { ScopedDialog as Dialog } from "@/utils/scoped-overlays";
import { $createMarkdownImageNode } from "../../shared/nodes/MarkdownImageNode";

export const MarkdownImageUrlDialog = (props: { paragraphKey: string; onClose: () => void }) => {
  const { paragraphKey, onClose } = props;
  const [editor] = useLexicalComposerContext();
  const [imageUrl, setImageUrl] = useState("");
  const [imageAlt, setImageAlt] = useState("Image");

  const closeImageDialog = () => {
    editor.update(
      () => {
        const paragraph = $getNodeByKey(paragraphKey);
        if ($isParagraphNode(paragraph)) paragraph.selectStart();
      },
      { tag: HISTORY_MERGE_TAG },
    );

    onClose();
    setTimeout(() => editor.focus(), 0);
  };

  const insertImage = (event: FormEvent) => {
    event.preventDefault();
    if (!imageUrl.trim()) return;

    editor.update(
      () => {
        const paragraph = $getNodeByKey(paragraphKey);
        if ($isParagraphNode(paragraph)) {
          paragraph.splice(0, 0, [$createMarkdownImageNode(imageUrl.trim(), imageAlt.trim() || "Image")]);
          const nextParagraph = $createParagraphNode();
          paragraph.insertAfter(nextParagraph);
          nextParagraph.select();
        }
      },
      { tag: HISTORY_MERGE_TAG },
    );
    onClose();
    setTimeout(() => editor.focus(), 0);
  };

  return (
    <Dialog.Root
      open
      finalFocusEl={() => editor.getRootElement()}
      onOpenChange={(details) => {
        if (!details.open) closeImageDialog();
      }}
    >
      <Dialog.Backdrop />
      <Dialog.Positioner>
        <Dialog.Content asChild>
          <form
            onSubmit={insertImage}
            onKeyDownCapture={(event) => {
              const form = event.currentTarget;
              handleDialogAcceptShortcut(event, () => form.requestSubmit(), Boolean(imageUrl.trim()));
            }}
          >
            <Dialog.Header>
              <Dialog.Title>Insert image</Dialog.Title>
            </Dialog.Header>
            <Dialog.Body>
              <Flex direction="column" gap="sm">
                <Field.Root required>
                  <Field.Label>Image URL</Field.Label>
                  <Input autoFocus value={imageUrl} onChange={(event) => setImageUrl(event.target.value)} />
                </Field.Root>
                <Field.Root>
                  <Field.Label>Alt text</Field.Label>
                  <Input value={imageAlt} onChange={(event) => setImageAlt(event.target.value)} />
                </Field.Root>
              </Flex>
            </Dialog.Body>
            <Dialog.Footer>
              <Button type="button" variant="ghost" onClick={closeImageDialog}>
                Cancel
              </Button>
              <Button type="submit" variant="primary" disabled={!imageUrl.trim()}>
                Insert image
              </Button>
            </Dialog.Footer>
          </form>
        </Dialog.Content>
      </Dialog.Positioner>
    </Dialog.Root>
  );
};
