import { Badge } from "@pstdio/ui-core/components";
import { Button as SdkButton } from "@ui-sdk/react/button";
import { Input as SdkInput } from "@ui-sdk/react/input";
import type { WorkbenchPanelRenderInput } from "../../model";
import { WorkbenchIcon } from "../../shell/shared/icon";
import { type KilnObject, type KilnVector, kilnObjects } from "./kiln-data";
import { kilnStore, toggleKilnVisibility, updateKilnVector } from "./kiln-state";
import { usePageSelection, useShowcaseStore } from "./showcase-store";

const axisColors = {
  X: "var(--pstdio-swatch-red)",
  Y: "var(--pstdio-swatch-green)",
  Z: "var(--pstdio-swatch-blue)",
} as const;

const VectorEditor = (props: {
  label: string;
  object: KilnObject;
  property: "position" | "rotation" | "scale";
  value: KilnVector;
}) => {
  const { label, object, property, value } = props;
  return (
    <div className="dashboard-stack" style={{ gap: "var(--pstdio-space-md)" }}>
      <p className="dashboard-text-caption" style={{ fontWeight: 600 }}>
        {label}
      </p>
      <div className="dashboard-row" style={{ gap: "var(--pstdio-space-md)" }}>
        {(["X", "Y", "Z"] as const).map((axis, index) => (
          <div key={axis} className="dashboard-row" style={{ gap: "var(--pstdio-space-xs)", flex: "1", minWidth: 0 }}>
            <p className="dashboard-text-caption" style={{ color: axisColors[axis], fontWeight: 600 }}>
              {axis}
            </p>
            <SdkInput
              aria-label={`${object.name} ${label.toLowerCase()} ${axis}`}
              type="number"
              data-size="xs"
              value={String(value[index])}
              step={property === "rotation" ? 1 : 0.1}
              onChange={(event) => updateKilnVector(object.id, property, index, Number(event.target.value))}
              style={{ minWidth: 0 }}
            />
          </div>
        ))}
      </div>
    </div>
  );
};

const SceneOutliner = (props: { input: WorkbenchPanelRenderInput; selectedId: string }) => {
  const { input, selectedId } = props;
  const state = useShowcaseStore(kilnStore);
  return (
    <div className="dashboard-stack" style={{ gap: 0, minHeight: 0 }}>
      <div
        className="dashboard-row"
        style={{
          gap: "var(--ui-spacing)",
          paddingInline: "var(--pstdio-space-lg)",
          paddingBlock: "var(--pstdio-space-md)",
          justifyContent: "space-between",
          borderBottomWidth: "1px",
          borderBottomStyle: "solid",
          borderColor: "var(--pstdio-border-subtle)",
        }}
      >
        <div className="dashboard-row" style={{ gap: "var(--pstdio-space-md)" }}>
          <WorkbenchIcon name="ListTree" />
          <p className="dashboard-label-caption">SCENE COLLECTION</p>
        </div>
      </div>
      <div
        className="dashboard-stack"
        style={{ gap: "var(--pstdio-space-xs)", padding: "var(--pstdio-space-md)", overflowY: "auto" }}
      >
        <div
          className="dashboard-row"
          style={{
            gap: "var(--ui-spacing)",
            paddingInlineStart: "var(--pstdio-space-md)",
            color: "var(--ui-muted-foreground)",
          }}
        >
          <WorkbenchIcon name="ChevronDown" size={12} />
          <WorkbenchIcon name="Boxes" size={13} />
          <p className="dashboard-text-caption" style={{ fontWeight: 600 }}>
            Collection
          </p>
        </div>
        {kilnObjects.map((object) => {
          const visible = state.objectStates[object.id]?.visible ?? false;
          return (
            <div key={object.id} className="dashboard-row" style={{ gap: "var(--pstdio-space-xs)" }}>
              <SdkButton
                data-size="xs"
                data-variant={selectedId === object.id ? "subtle" : "ghost"}
                aria-current={selectedId === object.id ? "true" : undefined}
                onClick={() => input.workbench.pageLocations.updateParams({ selection: object.id })}
                style={{
                  flex: "1",
                  minWidth: 0,
                  paddingInlineStart: "var(--pstdio-space-2xl)",
                  justifyContent: "flex-start",
                }}
              >
                <WorkbenchIcon name={object.icon} />
                <p style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{object.name}</p>
              </SdkButton>
              <SdkButton
                aria-label={`${visible ? "Hide" : "Show"} ${object.name}`}
                aria-pressed={!visible}
                data-size="xs"
                data-variant="ghost"
                onClick={() => toggleKilnVisibility(object.id)}
              >
                <WorkbenchIcon name={visible ? "Eye" : "EyeOff"} />
              </SdkButton>
            </div>
          );
        })}
      </div>
    </div>
  );
};

export const KilnInspector = (props: { input: WorkbenchPanelRenderInput }) => {
  const { input } = props;
  const state = useShowcaseStore(kilnStore);
  const selectedId = usePageSelection(input.workbench) ?? kilnObjects[0].id;
  const object = kilnObjects.find((item) => item.id === selectedId) ?? kilnObjects[0];
  const objectState = state.objectStates[object.id];

  return (
    <div
      className="dashboard-stack"
      style={{ gap: 0, height: "100%", minHeight: 0, backgroundColor: "var(--pstdio-editor-background)" }}
    >
      <div
        style={{
          flexShrink: "0",
          maxHeight: "50%",
          overflowY: "auto",
          borderBottomWidth: "1px",
          borderBottomStyle: "solid",
          borderColor: "var(--ui-border)",
        }}
      >
        <SceneOutliner input={input} selectedId={selectedId} />
      </div>
      <div
        className="dashboard-stack"
        style={{
          gap: "var(--pstdio-space-2xl)",
          flex: "1",
          minHeight: 0,
          overflowY: "auto",
          padding: "var(--pstdio-space-xl)",
        }}
      >
        <div className="dashboard-row" style={{ gap: "var(--ui-spacing)", justifyContent: "space-between" }}>
          <div className="dashboard-row" style={{ gap: "var(--ui-spacing)", minWidth: 0 }}>
            <div
              style={{
                width: "calc(var(--ui-spacing) * 8)",
                height: "calc(var(--ui-spacing) * 8)",
                borderRadius: "var(--ui-radius)",
                backgroundColor: `var(--pstdio-swatch-${object.tint})`,
                display: "grid",
                placeItems: "center",
                flexShrink: "0",
              }}
            >
              <WorkbenchIcon name={object.icon} color="white" />
            </div>
            <div className="dashboard-stack" style={{ gap: 0, minWidth: 0 }}>
              <p
                className="dashboard-text-small"
                style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", fontWeight: 600 }}
              >
                {object.name}
              </p>
              <p className="dashboard-text-caption" style={{ color: "var(--ui-muted-foreground)", fontWeight: 400 }}>
                {object.kind}
              </p>
            </div>
          </div>
          <Badge tone={objectState.visible ? "primary" : "neutral"}>{objectState.visible ? "Visible" : "Hidden"}</Badge>
        </div>
        <div className="dashboard-stack" style={{ gap: "var(--pstdio-space-xl)" }}>
          <div className="dashboard-row" style={{ gap: "var(--ui-spacing)", justifyContent: "space-between" }}>
            <div className="dashboard-row" style={{ gap: "var(--pstdio-space-md)" }}>
              <WorkbenchIcon name="Move3d" />
              <p className="dashboard-label-caption">BASE TRANSFORM</p>
            </div>
            <SdkButton
              aria-label="Reset transform"
              data-size="xs"
              data-variant="ghost"
              onClick={() => {
                updateKilnVector(object.id, "position", 0, object.position[0]);
                updateKilnVector(object.id, "position", 1, object.position[1]);
                updateKilnVector(object.id, "position", 2, object.position[2]);
                updateKilnVector(object.id, "rotation", 0, object.rotation[0]);
                updateKilnVector(object.id, "rotation", 1, object.rotation[1]);
                updateKilnVector(object.id, "rotation", 2, object.rotation[2]);
                updateKilnVector(object.id, "scale", 0, object.scale[0]);
                updateKilnVector(object.id, "scale", 1, object.scale[1]);
                updateKilnVector(object.id, "scale", 2, object.scale[2]);
              }}
            >
              <WorkbenchIcon name="RotateCcw" />
            </SdkButton>
          </div>
          <VectorEditor label="Position" object={object} property="position" value={objectState.position} />
          <VectorEditor label="Rotation" object={object} property="rotation" value={objectState.rotation} />
          <VectorEditor label="Scale" object={object} property="scale" value={objectState.scale} />
        </div>
        <div
          className="dashboard-stack"
          style={{
            gap: "var(--pstdio-space-lg)",
            paddingTop: "var(--pstdio-space-xl)",
            borderTopWidth: "1px",
            borderTopStyle: "solid",
            borderColor: "var(--pstdio-border-subtle)",
          }}
        >
          <div className="dashboard-row" style={{ gap: "var(--pstdio-space-md)" }}>
            <WorkbenchIcon name="Gem" />
            <p className="dashboard-label-caption">MATERIAL</p>
          </div>
          <div className="dashboard-row" style={{ gap: "var(--ui-spacing)", justifyContent: "space-between" }}>
            <p className="dashboard-text-small" style={{ color: "var(--ui-muted-foreground)", fontWeight: 400 }}>
              Surface
            </p>
            <div className="dashboard-row" style={{ gap: "var(--pstdio-space-md)" }}>
              <div
                style={{
                  width: "calc(var(--ui-spacing) * 4)",
                  height: "calc(var(--ui-spacing) * 4)",
                  borderRadius: "9999px",
                  backgroundColor: `var(--pstdio-swatch-${object.tint})`,
                }}
              />
              <p className="dashboard-text-small" style={{ fontWeight: 600 }}>
                Kiln Clay
              </p>
            </div>
          </div>
          <div className="dashboard-row" style={{ gap: "var(--ui-spacing)", justifyContent: "space-between" }}>
            <p className="dashboard-text-small" style={{ color: "var(--ui-muted-foreground)", fontWeight: 400 }}>
              Roughness
            </p>
            <p className="dashboard-text-small" style={{ fontWeight: 600 }}>
              0.42
            </p>
          </div>
        </div>
      </div>
    </div>
  );
};
