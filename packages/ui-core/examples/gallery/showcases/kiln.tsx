import { Button, ColorEditor, Input } from "@pstdio/ui-core/components";
import { Workbench } from "@pstdio/ui-core/workbench";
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
import { Bar, NavItem, Pane, Scrubber, Tool } from "./studio";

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
        <Pane
          title="Scene viewport"
          header={
            <Bar icon={Aperture} name="Kiln">
              <span>Still life.scene</span>
            </Bar>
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
                    <button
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
                  <Tool icon={Grid3X3} label="Wireframe" pressed={wire} onClick={() => wireframe(!wire)} />
                  <Tool icon={RotateCcw} label="Reset camera" onClick={() => scene.current?.reset()} />
                </>
              )}
            </div>
            <div className="kiln-axis">
              X <span>Y</span> Z
            </div>
          </div>
        </Pane>
      }
      side={{
        label: "Side panel",
        size: 252,
        minSize: 190,
        content: (
          <Pane title="Scene inspector" header={<Bar icon={SlidersHorizontal} name="Scene inspector" />}>
            <div className="studio-section">
              <p className="studio-micro">Scene collection</p>
              <div>
                {items.map((item, i) => (
                  <NavItem
                    key={item.name}
                    icon={shapeIcons[i]}
                    active={selected === item.name}
                    onClick={() => select(item.name)}
                  >
                    {item.name}
                  </NavItem>
                ))}
              </div>
              <hr className="studio-line" />
              <h2>{current.name}</h2>
              <p className="studio-micro">Position</p>
              <div className="kiln-values">
                {["X", "Y", "Z"].map((axis, i) => (
                  <label key={axis} htmlFor={`kiln-position-${axis}`}>
                    {axis}
                    <Input
                      id={`kiln-position-${axis}`}
                      type="number"
                      step=".1"
                      aria-label={`${selected} position ${axis}`}
                      value={String(Number(pose[i].toFixed(2)))}
                      onChange={(e) => {
                        if (!Number.isFinite(e.target.valueAsNumber)) return;
                        const next = [...pose] as Vec;
                        next[i] = e.target.valueAsNumber;
                        keyPose(next);
                      }}
                    />
                  </label>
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
          </Pane>
        ),
      }}
      bottom={{
        label: "Timeline",
        size: 160,
        minSize: 150,
        maxSize: 230,
        content: (
          <Pane title="Animation timeline">
            <div className="kiln-sequence">
              <header>
                <strong>Dope sheet</strong>
                <Tool icon={SkipBack} label="First frame" onClick={() => seek(1)} />
                <Tool
                  icon={playing ? Pause : Play}
                  label={playing ? "Pause animation" : "Play animation"}
                  onClick={() => play(!playing)}
                />
                <output>Frame {frame} / 120</output>
              </header>
              <div className="kiln-scrub">
                <span>24 fps</span>
                <Scrubber label="Animation frame" min={1} max={120} value={frame} onChange={seek} />
              </div>
              {items.map((item) => (
                <div className="kiln-lane" key={item.name}>
                  <button aria-pressed={selected === item.name} onClick={() => select(item.name)}>
                    {item.name}
                  </button>
                  <div>
                    {[1, ...item.keys.map((k) => k.frame)].map((f) => (
                      <button
                        key={f}
                        title={`${item.name}, frame ${f}`}
                        aria-label={`${item.name} keyframe ${f}`}
                        style={{ left: `${((f - 1) / 119) * 100}%` }}
                        onClick={() => {
                          seek(f);
                          select(item.name);
                        }}
                      />
                    ))}
                    <i style={{ left: `${((frame - 1) / 119) * 100}%` }} />
                  </div>
                </div>
              ))}
            </div>
          </Pane>
        ),
      }}
    />
  );
};
