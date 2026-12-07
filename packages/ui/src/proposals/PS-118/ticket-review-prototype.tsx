import { Badge, Box, Button, Separator, useRecipe } from "@chakra-ui/react";
import type { LexicalEditor } from "lexical";
import { FileText, History, RotateCcw } from "lucide-react";
import { useRef, useState } from "react";
import { SearchableMenu } from "@/components/overlays/searchable-menu";
import { ScrollArea } from "@/components/primitives/scroll-area";
import { Switch } from "@/components/primitives/switch";
import { MarkdownEditor as ResourceEditor } from "@/components/rich-text/markdown-editor/markdown-editor";
import { ChangePreview, HandoffDialog, SessionPreview } from "./handoff-dialog";
import { MarkdownEditor } from "./markdown-editor";
import { PlannerPreview } from "./planner-preview";
import { ResourceActivity } from "./resource-activity";
import { reviewDocumentRecipe } from "./review-document-recipe";
import { ReviewPlugin, selectComment } from "./review-plugin";
import { useResourceActivity } from "./use-resource-activity";

function ResourceReview() {
  const controller = useResourceActivity();
  const [collectionOpen, setCollectionOpen] = useState(false);
  const [showMarkdown, setShowMarkdown] = useState(false);
  const editorRef = useRef<LexicalEditor | null>(null);
  const activityRef = useRef<HTMLDivElement>(null);
  const styles = useRecipe({ recipe: reviewDocumentRecipe })();
  const { resource, activity } = controller;
  if (collectionOpen)
    return <PlannerPreview openCount={controller.openCount} onOpen={() => setCollectionOpen(false)} />;

  return (
    <div
      className="pstdio-stack"
      style={{
        height: "100%",
        minHeight: 0,
        gap: 0,
        backgroundColor: "var(--ui-background)",
        color: "var(--ui-foreground)",
      }}
    >
      <div
        className="pstdio-row"
        style={{
          paddingInline: "var(--pstdio-space-xl)",
          paddingBlock: "var(--pstdio-space-lg)",
          borderBottomWidth: "1px",
          borderBottomStyle: "solid",
          borderColor: "var(--pstdio-border-subtle)",
          justifyContent: "space-between",
          flexWrap: "wrap",
        }}
      >
        <div className="pstdio-row" style={{ minWidth: 0, gap: "var(--pstdio-space-md)" }}>
          {resource.id === "PS-118" && (
            <Button
              variant="ghost"
              size="xs"
              onClick={() => {
                controller.recordBodyChange();
                setCollectionOpen(true);
              }}
            >
              Planner
            </Button>
          )}
          <SearchableMenu
            trigger={
              <Button variant="ghost" size="xs">
                <FileText />
                {resource.label}
              </Button>
            }
            searchPlaceholder="Find a resource"
            emptyState={<p style={{ padding: "var(--pstdio-space-lg)" }}>No resources</p>}
            items={controller.resources.map((item) => ({
              id: item.id,
              label: item.label,
              isSelected: item.id === resource.id,
              onSelect: () => controller.selectResource(item.id),
            }))}
          />
        </div>
        <div className="pstdio-row" style={{ gap: "var(--pstdio-space-md)" }}>
          {resource.status && (
            <SearchableMenu
              trigger={
                <Button variant="ghost" size="xs">
                  {resource.status}
                </Button>
              }
              searchPlaceholder="Change status"
              emptyState={<p style={{ padding: "var(--pstdio-space-lg)" }}>No statuses</p>}
              items={["Backlog", "In progress", "Done"].map((status) => ({
                id: status,
                label: status,
                isSelected: resource.status === status,
                onSelect: () => controller.setStatus(status),
              }))}
            />
          )}
          {activity && (
            <Button variant="ghost" size="xs" onClick={() => activityRef.current?.scrollIntoView({ block: "start" })}>
              <History />
              Activity
            </Button>
          )}
        </div>
      </div>
      <ScrollArea contentProps={{ style: { width: "100%" } }} style={{ flex: 1, minHeight: 0 }}>
        <div
          className="pstdio-stack"
          style={{
            maxWidth: "46rem",
            marginInline: "auto",
            paddingInline: "var(--pstdio-space-xl)",
            paddingBlock: "var(--pstdio-space-2xl)",
            gap: "var(--pstdio-space-3xl)",
          }}
        >
          <Box
            css={styles}
            onBlurCapture={(event) => {
              if (!event.currentTarget.contains(event.relatedTarget)) controller.recordBodyChange();
            }}
          >
            {activity?.comments ? (
              <MarkdownEditor
                key={resource.id}
                defaultState={resource.markdown}
                isEditable
                scrollable={false}
                padding="0"
                onChange={controller.editBody}
                onComment={() => {
                  if (editorRef.current) selectComment(editorRef.current, controller.selectQuote);
                }}
                reviewPlugin={
                  <ReviewPlugin
                    threads={controller.threads}
                    onTextChange={controller.setDocumentText}
                    showResolved={false}
                    onSelect={controller.selectQuote}
                    onOpen={controller.openThread}
                    onReady={(editor) => {
                      editorRef.current = editor;
                    }}
                  />
                }
              />
            ) : (
              <ResourceEditor
                key={resource.id}
                defaultState={resource.markdown}
                isEditable
                scrollable={false}
                padding="0"
                onChange={controller.editBody}
              />
            )}
          </Box>
          {activity && (
            <div ref={activityRef}>
              <Separator mb="lg" />
              <ResourceActivity key={resource.id} controller={controller} />
            </div>
          )}
        </div>
      </ScrollArea>
      {showMarkdown && (
        <ScrollArea
          style={{
            maxHeight: "12rem",
            borderStyle: "solid",
            borderTopWidth: "1px",
            borderColor: "var(--pstdio-border-subtle)",
          }}
        >
          <Box as="pre" p="sm" whiteSpace="pre-wrap" textStyle="paragraph/S/regular">
            {resource.markdown}
          </Box>
        </ScrollArea>
      )}
      <div
        className="pstdio-row"
        style={{
          paddingInline: "var(--pstdio-space-lg)",
          paddingBlock: "var(--pstdio-space-md)",
          gap: "var(--pstdio-space-xl)",
          flexWrap: "wrap",
          borderTopWidth: "1px",
          borderTopStyle: "solid",
          borderColor: "var(--pstdio-border-subtle)",
        }}
      >
        <Badge variant="chip">Prototype controls</Badge>
        <Switch checked={controller.failHandoff} onCheckedChange={({ checked }) => controller.setFailHandoff(checked)}>
          Fail handoffs
        </Switch>
        <Switch checked={showMarkdown} onCheckedChange={({ checked }) => setShowMarkdown(checked)}>
          Show Markdown
        </Switch>
      </div>
      <HandoffDialog controller={controller} />
      <SessionPreview controller={controller} />
      <ChangePreview controller={controller} />
    </div>
  );
}

export function TicketReviewPrototype() {
  const [version, setVersion] = useState(0);
  return (
    <div className="pstdio-stack" style={{ width: "100%", height: "100vh", minHeight: 0, gap: 0 }}>
      <div
        className="pstdio-row"
        style={{
          justifyContent: "end",
          paddingInline: "var(--pstdio-space-lg)",
          paddingBlock: "var(--pstdio-space-md)",
          backgroundColor: "var(--ui-background)",
          borderBottomWidth: "1px",
          borderBottomStyle: "solid",
          borderColor: "var(--pstdio-border-subtle)",
        }}
      >
        <Button variant="ghost" size="xs" onClick={() => setVersion(version + 1)}>
          <RotateCcw />
          Reset prototype
        </Button>
      </div>
      <div style={{ flex: "1", minHeight: 0 }}>
        <ResourceReview key={version} />
      </div>
    </div>
  );
}
