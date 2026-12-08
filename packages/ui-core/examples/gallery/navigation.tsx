/** @jsxImportSource @emotion/react */
import {
  Breadcrumb,
  Button,
  ScrollArea,
  ScrollAreaContent,
  ScrollAreaCorner,
  ScrollAreaScrollbar,
  ScrollAreaThumb,
  ScrollAreaViewport,
} from "@pstdio/ui-core/components";
import { FileText, Folder, House, LockKeyhole, Settings, Trash2 } from "lucide-react";
import { useRef, useState } from "react";
import { GallerySection, row, Sample, well } from "./layout";

import { BreadcrumbOverflow } from "./overflow-navigation";

const breadcrumbs = [
  { label: "Home", Icon: House },
  { label: "Projects", Icon: Folder },
  { label: "Current project", Icon: FileText },
] as const;

const navigationRows = [
  { label: "Overview", Icon: FileText },
  { label: "Settings", Icon: Settings },
  { label: "Locked resource", Icon: LockKeyhole },
  { label: "Delete project", Icon: Trash2 },
] as const;

export const Navigation = () => {
  const [depth, setDepth] = useState(breadcrumbs.length - 1);
  const [selected, setSelected] = useState("Settings");
  const activeVariants: Record<string, "solid" | "destructive"> = {
    [selected]: "solid",
    "Delete project": "destructive",
  };
  const focusCrumb = useRef(false);
  const next = breadcrumbs[depth + 1];

  const navigate = (index: number) => {
    focusCrumb.current = true;
    setDepth(index);
  };
  return (
    <GallerySection title="Layout & navigation">
      <Sample title="Header">
        <header css={[well, row, { justifyContent: "space-between" }]}>
          <strong>Project settings</strong>
          <Button>Edit</Button>
        </header>
      </Sample>
      <Sample title="Breadcrumb">
        <Breadcrumb
          label="Preview breadcrumb"
          items={breadcrumbs
            .slice(0, depth + 1)
            .map(({ label, Icon }) => ({ label, icon: <Icon aria-hidden="true" /> }))}
          onNavigate={navigate}
          currentRef={(element) => {
            if (!element || !focusCrumb.current) return;
            focusCrumb.current = false;
            element.focus();
          }}
        />
        {next && (
          <Button css={{ justifySelf: "start" }} onClick={() => navigate(depth + 1)}>
            Open {next.label}
          </Button>
        )}
      </Sample>
      <BreadcrumbOverflow />
      <Sample title="Rows">
        {navigationRows.map(({ label, Icon }) => (
          <Button
            key={label}
            disabled={label === "Locked resource"}
            data-variant={activeVariants[label]}
            aria-pressed={selected === label}
            css={{ justifyContent: "flex-start" }}
            onClick={() => setSelected(label)}
          >
            <Icon aria-hidden="true" /> {label}
          </Button>
        ))}
      </Sample>
      <Sample title="Scroll area">
        <ScrollArea type="always" css={{ blockSize: "calc(var(--pstdio-row-height) * 4)" }}>
          <ScrollAreaViewport aria-label="Recent project files" tabIndex={0}>
            <ScrollAreaContent>
              <ul css={{ inlineSize: "max-content", margin: 0, paddingInlineStart: "var(--pstdio-space-xl)" }}>
                {Array.from({ length: 16 }, (_, index) => (
                  <li key={index}>Project review and planning notes for iteration {index + 1}.md</li>
                ))}
              </ul>
            </ScrollAreaContent>
          </ScrollAreaViewport>
          <ScrollAreaScrollbar>
            <ScrollAreaThumb />
          </ScrollAreaScrollbar>
          <ScrollAreaScrollbar orientation="horizontal">
            <ScrollAreaThumb />
          </ScrollAreaScrollbar>
          <ScrollAreaCorner />
        </ScrollArea>
      </Sample>
    </GallerySection>
  );
};
