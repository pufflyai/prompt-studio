import {
  Button,
  ColorEditor,
  Field,
  FieldLabel,
  IconButton,
  ListRowButton,
  NumberStepper,
  Separator,
  ValueSlider,
} from "@pstdio/ui-core/components";
import { Panel, ToolbarSpacer, Workbench, WorkbenchScrollPanel, WorkbenchToolbar } from "@pstdio/ui-core/workbench";
import {
  Aperture,
  Box,
  Camera,
  Circle,
  Diamond,
  Grid3X3,
  Pause,
  Play,
  RotateCcw,
  SkipBack,
  SlidersHorizontal,
  Torus,
} from "lucide-react";
import { useEffect, useEffectEvent, useRef, useState } from "react";
import { objects, poseAt, renderStage, type Vec } from "./kiln-scene";

const shapeIcons = [Box, Circle, Torus];
export const KilnApp = () => {
  const [items, setItems] = useState(objects);
  const [selected, select] = useState("Cube");
  const [frame, setFrame] = useState(1);
  const [playing, play] = useState(false);
  const [wire, wireframe] = useState(false);
  const [fallback, setFallback] = useState(false);
  const canvas = useRef<HTMLCanvasElement>(null);
  const scene = useRef<ReturnType<typeof renderStage>>(null);
  const current = items.find((i) => i.name === selected)!;
  const pose = poseAt(current, frame);
  useEffect(() => {
    if (!canvas.current) return;
    try {
      scene.current = renderStage(canvas.current, select);
    } catch {
      setFallback(true);
    }
    return () => {
      scene.current?.dispose();
      scene.current = null;
    };
  }, []);
  useEffect(() => scene.current?.sync(items, frame, selected, wire), [items, frame, selected, wire]);
  const startingFrame = useEffectEvent(() => frame);
  useEffect(() => {
    if (!playing) return;
    const start = performance.now();
    const initial = startingFrame();
    const id = window.setInterval(
      () => setFrame(1 + ((initial - 1 + Math.floor(((performance.now() - start) * 24) / 1000)) % 120)),
      1000 / 24,
    );
    return () => clearInterval(id);
  }, [playing]);
  const seek = (value: number) => {
    play(false);
    setFrame(value);
  };
  const keyPose = (position: Vec) => {
    play(false);
    setItems((all) =>
      all.map((item) => {
        if (item.name !== selected) return item;
        if (frame === 1) return { ...item, position };
        return {
          ...item,
          keys: [...item.keys.filter((k) => k.frame !== frame), { frame, position }].sort((a, b) => a.frame - b.frame),
        };
      }),
    );
  };
  return (
    <Workbench
      label="Kiln workbench"
      mode={{ regionSettings: { bottom: { canClose: false, movable: false } } }}
      main={
        <Panel
          aria-label="Scene viewport"
          header={
            <WorkbenchToolbar bordered>
              <Aperture aria-hidden="true" />
              <strong>Kiln</strong>
              <ToolbarSpacer />
              <span>Still life.scene</span>
            </WorkbenchToolbar>
          }
        >
          <div className="kiln-stage">
            <canvas
              ref={canvas}
              aria-label="Perspective viewport, drag to orbit and scroll to zoom"
              hidden={fallback}
            />
            {fallback && (
              <fieldset className="kiln-elevation" aria-label="Front elevation">
                {items.map((item, i) => {
                  const [x, y] = poseAt(item, frame);
                  return (
                    <Button
                      key={item.name}
                      aria-label={`Select ${item.name}`}
                      data-shape={i}
                      style={{
                        left: `calc(48% + ${x * 45}px)`,
                        bottom: `calc(20% + ${y * 25}px)`,
                        backgroundColor: item.color,
                      }}
                      onClick={() => select(item.name)}
                    />
                  );
                })}
              </fieldset>
            )}
            <div className="kiln-camera">
              <Camera size={13} />
              {fallback ? "Front elevation" : "Perspective"}
            </div>
            <div className="kiln-view-tools">
              {!fallback && (
                <>
                  <IconButton
                    data-variant="ghost"
                    aria-label="Wireframe"
                    aria-pressed={wire}
                    onClick={() => wireframe(!wire)}
                  >
                    <Grid3X3 aria-hidden="true" />
                  </IconButton>
                  <IconButton data-variant="ghost" aria-label="Reset camera" onClick={() => scene.current?.reset()}>
                    <RotateCcw aria-hidden="true" />
                  </IconButton>
                </>
              )}
            </div>
            <div className="kiln-axis">
              X <span>Y</span> Z
            </div>
          </div>
        </Panel>
      }
      side={{
        label: "Side panel",
        size: 252,
        minSize: 190,
        content: (
          <WorkbenchScrollPanel
            label="Scene inspector"
            header={
              <WorkbenchToolbar bordered>
                <SlidersHorizontal aria-hidden="true" />
                <strong>Scene inspector</strong>
              </WorkbenchToolbar>
            }
          >
            <div className="studio-section">
              <p className="studio-micro">Scene collection</p>
              <div className="kiln-object-list">
                {items.map((item, i) => {
                  const Shape = shapeIcons[i];
                  return (
                    <ListRowButton
                      key={item.name}
                      aria-pressed={selected === item.name}
                      onClick={() => select(item.name)}
                    >
                      <Shape data-pstdio-icon="base" aria-hidden="true" />
                      {item.name}
                    </ListRowButton>
                  );
                })}
              </div>
              <Separator />
              <h2>{current.name}</h2>
              <p className="studio-micro">Position</p>
              <div className="kiln-values">
                {["X", "Y", "Z"].map((axis, i) => (
                  <Field key={axis}>
                    <FieldLabel>
                      <span data-slot="visually-hidden">{selected} position </span>
                      {axis}
                    </FieldLabel>
                    <NumberStepper
                      key={selected}
                      label={`${selected} position ${axis}`}
                      step={0.01}
                      largeStep={0.1}
                      value={Number(pose[i].toFixed(2))}
                      onValueChange={(value) => {
                        if (value === null) return;
                        const next = [...pose] as Vec;
                        next[i] = value;
                        keyPose(next);
                      }}
                    />
                  </Field>
                ))}
              </div>
              <div className="kiln-material">
                <span>Material</span>
                <ColorEditor
                  label={`${selected} material`}
                  value={current.color}
                  onValueChange={(color) =>
                    setItems((all) => all.map((o) => (o.name === selected ? { ...o, color } : o)))
                  }
                />
              </div>
              <Button data-variant="outline" onClick={() => keyPose(pose)}>
                <Diamond size={13} /> Set position key
              </Button>
            </div>
          </WorkbenchScrollPanel>
        ),
      }}
      bottom={{
        label: "Timeline",
        size: 160,
        minSize: 150,
        maxSize: 230,
        content: (
          <WorkbenchScrollPanel label="Animation timeline">
            <div className="kiln-sequence">
              <header>
                <strong>Dope sheet</strong>
                <IconButton data-variant="ghost" aria-label="First frame" onClick={() => seek(1)}>
                  <SkipBack aria-hidden="true" />
                </IconButton>
                <IconButton
                  data-variant="ghost"
                  aria-label={playing ? "Pause animation" : "Play animation"}
                  onClick={() => play(!playing)}
                >
                  {playing ? <Pause aria-hidden="true" /> : <Play aria-hidden="true" />}
                </IconButton>
                <output>Frame {frame} / 120</output>
              </header>
              <div className="kiln-scrub">
                <span>24 fps</span>
                <ValueSlider
                  className="studio-scrubber"
                  label="Animation frame"
                  min={1}
                  max={120}
                  value={frame}
                  onChange={seek}
                />
              </div>
              {items.map((item) => (
                <div className="kiln-lane" key={item.name}>
                  <Button data-variant="ghost" aria-pressed={selected === item.name} onClick={() => select(item.name)}>
                    {item.name}
                  </Button>
                  <div>
                    {[1, ...item.keys.map((k) => k.frame)].map((f) => (
                      <IconButton
                        key={f}
                        data-variant="ghost"
                        className="kiln-keyframe"
                        aria-label={`${item.name} keyframe ${f}`}
                        style={{ left: `${((f - 1) / 119) * 100}%` }}
                        onClick={() => {
                          seek(f);
                          select(item.name);
                        }}
                      >
                        <Diamond aria-hidden="true" />
                      </IconButton>
                    ))}
                    <i style={{ left: `${((frame - 1) / 119) * 100}%` }} />
                  </div>
                </div>
              ))}
            </div>
          </WorkbenchScrollPanel>
        ),
      }}
    />
  );
};
