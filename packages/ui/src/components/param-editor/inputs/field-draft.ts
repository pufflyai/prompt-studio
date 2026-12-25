import { useEffect, useRef, useState } from "react";

/**
 * A field's text while the person edits it. A newly saved value waits until they leave the field, so an
 * update from elsewhere or a rejected save never replaces what they are typing.
 */
export const useFieldDraft = (saved: string) => {
  const [draft, setDraft] = useState(saved);
  const focused = useRef(false);
  const waiting = useRef<string | undefined>(undefined);

  useEffect(() => {
    if (focused.current) waiting.current = saved;
    else setDraft(saved);
  }, [saved]);

  return {
    draft,
    setDraft,
    focus() {
      focused.current = true;
      waiting.current = undefined;
    },
    /** Pass true when leaving the field also saved the draft. The saved value then follows on its own. */
    blur(saving: boolean) {
      focused.current = false;
      if (!saving && waiting.current !== undefined) setDraft(waiting.current);
      waiting.current = undefined;
    },
  };
};
