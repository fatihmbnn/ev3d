import {
  computeWallFootprints,
  distance,
  labelPoint,
  polygonArea,
  type Floor,
  type Vec2,
} from "@ev3d/plan-core";
import type Konva from "konva";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  Arc,
  Circle,
  Group,
  Image as KImage,
  Layer,
  Line,
  Rect,
  Shape,
  Stage,
  Text,
} from "react-konva";
import { useEditorStore, usePlanDoc, type Tool } from "./editorStore";
import { FurnitureShapes } from "./FurnitureShapes";
import { useCatalog } from "./useCatalog";
import { isTyping } from "./tools";
import {
  addOpening,
  addWall,
  deleteOpening,
  deleteWall,
  floorOf,
  moveOpening,
  moveVertex,
  moveWall,
  splitWall,
  wallLength,
  OPENING_DEFAULTS,
} from "./model/commands";
import { deleteFurniture, drawnItems, furnitureAt, placeFurniture } from "./model/furniture";
import { hitTest, nearestWall, openEnds, type Hit } from "./model/hit";
import { snapPoint, snapToGrid, type SnapResult } from "./model/snap";
import { openingSymbol } from "./model/symbols";
import {
  formatArea,
  formatMeters,
  toScreen,
  toWorld,
  zoomAt,
  type ViewTransform,
} from "./model/view";
import { getLang, t } from "@/i18n";

const SNAP_PX = 10;
const FONT = "Sofia Sans Variable, system-ui, sans-serif";
const COLORS = {
  wall: "#1d3b33",
  wallLow: "#e0b01c",
  wallSelected: "#0b8a69",
  room: "#ffffff",
  roomSelected: "#d3f0e4",
  grid: "#dbe7e1",
  gridMajor: "#c0d3ca",
  open: "#c2341d",
  preview: "#0b8a69",
  floorCut: "#ffffff",
};

/** Keeps the labels readable over furniture. */
const HALO = {
  stroke: "#ffffff",
  strokeWidth: 4,
  fillAfterStrokeEnabled: true,
  lineJoin: "round",
} as const;

type Drag =
  | { kind: "pan"; start: Vec2; view: ViewTransform }
  | { kind: "vertex"; from: Vec2 }
  | { kind: "wall"; id: string; start: Vec2 }
  | { kind: "opening"; id: string; wallId: string }
  | { kind: "furniture"; id: string; grab: Vec2 };

interface Props {
  width: number;
  height: number;
}

/** Konva 2D plan editor canvas: grid, background image, plan, previews and tool input. */
export function PlanCanvas({ width, height }: Props) {
  const plan = usePlanDoc();
  const floor = floorOf(plan);
  const view = useEditorStore((s) => s.view);
  const tool = useEditorStore((s) => s.tool);
  const selection = useEditorStore((s) => s.selection);
  const calibration = useEditorStore((s) => s.calibration);
  const imageOpacity = useEditorStore((s) => s.imageOpacity);
  const store = useEditorStore.getState;

  const stageRef = useRef<Konva.Stage>(null);
  const [pointer, setPointer] = useState<Vec2 | null>(null);
  const [snap, setSnap] = useState<SnapResult | null>(null);
  // The drawing chain belongs to the wall tool; switching tools drops it.
  const [chainState, setChainState] = useState<{ tool: Tool; last: Vec2; first: Vec2 } | null>(
    null,
  );
  const chain = chainState?.tool === tool ? chainState : null;
  const setChain = (c: { last: Vec2; first: Vec2 } | null) => setChainState(c && { ...c, tool });
  const [lengthInput, setLengthInput] = useState("");
  const drag = useRef<Drag | null>(null);
  const [panKey, setPanKey] = useState(false);
  const tolerance = SNAP_PX / view.scale;

  const footprints = useMemo(() => computeWallFootprints(floor.walls), [floor.walls]);
  const ends = useMemo(() => openEnds(floor), [floor]);
  const wallsById = useMemo(() => new Map(floor.walls.map((w) => [w.id, w])), [floor.walls]);
  const image = useBackgroundImage(plan.source.backgroundImage);
  const catalog = useCatalog();
  const showFurniture = useEditorStore((s) => s.showFurniture);
  const furniture = useMemo(
    () => (showFurniture ? drawnItems(floor.furniture, catalog) : []),
    [floor.furniture, catalog, showFurniture],
  );
  /** The dragged item stands where it cannot stay. */
  const [colliding, setColliding] = useState<string | null>(null);

  const worldAt = (): Vec2 | null => {
    const p = stageRef.current?.getPointerPosition();
    return p ? toWorld(view, p) : null;
  };

  const doSnap = (raw: Vec2, alt: boolean, exclude?: Vec2): SnapResult => {
    const walls = exclude
      ? floor.walls.filter((w) => distance(w.a, exclude) > 1e-6 && distance(w.b, exclude) > 1e-6)
      : floor.walls;
    return snapPoint(raw, { walls, from: chain?.last, tolerance, disabled: alt });
  };

  const placeWallTo = (end: Vec2) => {
    if (!chain) return;
    const s = store();
    if (distance(chain.last, end) < 0.05) return;
    setLengthInput("");
    s.apply(addWall(plan, chain.last, end, s.wallKind));
    // Closing onto the first point, or onto an existing corner of another run, ends the chain.
    const closes =
      distance(end, chain.first) < 1e-6 ||
      floor.walls.some((w) => distance(w.a, end) < 1e-6 || distance(w.b, end) < 1e-6);
    setChain(closes ? null : { last: end, first: chain.first });
  };

  // ---- Keyboard: length entry while drawing, Esc, Space-pan ---------------------------------
  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      if (isTyping(e)) return;
      if (e.code === "Space") {
        if (!panKey) setPanKey(true);
        e.preventDefault();
        return;
      }
      if (tool === "wall" && chain) {
        if (/^[0-9]$/.test(e.key) || e.key === "," || e.key === ".") {
          setLengthInput((s) => s + (e.key === "," ? "." : e.key));
          e.preventDefault();
          return;
        }
        if (e.key === "Backspace" && lengthInput) {
          setLengthInput((s) => s.slice(0, -1));
          e.preventDefault();
          return;
        }
        if (e.key === "Enter" && lengthInput && pointer) {
          const len = Number(lengthInput);
          if (len > 0.05) {
            const dirSnap = snapPoint(pointer, { walls: [], from: chain.last, tolerance: 0 });
            const d = sub2(dirSnap.point, chain.last);
            const n = Math.hypot(d.x, d.y) || 1;
            const end = { x: chain.last.x + (d.x / n) * len, y: chain.last.y + (d.y / n) * len };
            placeWallTo(snapToGrid(end, 0.005));
          }
          setLengthInput("");
          e.preventDefault();
          return;
        }
      }
      if (e.key === "Escape") {
        if (chain) setChain(null);
        else store().select(null);
        setLengthInput("");
      }
    };
    const up = (e: KeyboardEvent) => {
      if (e.code === "Space") setPanKey(false);
    };
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    return () => {
      window.removeEventListener("keydown", down);
      window.removeEventListener("keyup", up);
    };
  });

  // ---- Pointer --------------------------------------------------------------------------------
  const onDown = (e: Konva.KonvaEventObject<PointerEvent>) => {
    const raw = worldAt();
    const screen = stageRef.current?.getPointerPosition();
    if (!raw || !screen) return;
    const s = store();
    if (e.evt.button === 1 || e.evt.button === 2 || panKey) {
      if (e.evt.button === 2 && chain) {
        setChain(null);
        return;
      }
      drag.current = { kind: "pan", start: screen, view };
      return;
    }
    const alt = e.evt.altKey;
    switch (tool) {
      case "wall": {
        const p = doSnap(raw, alt).point;
        if (!chain) setChain({ last: p, first: p });
        else placeWallTo(p);
        return;
      }
      case "select": {
        const hit = hitTest(raw, floor, tolerance);
        // Walls and their openings first, then the furniture, then the room it stands in.
        const item = !hit || hit.kind === "room" ? furnitureAt(raw, furniture) : null;
        const placed = item && floor.furniture.find((f) => f.id === item);
        if (placed) {
          s.select({ kind: "furniture", id: placed.id });
          s.beginDrag();
          const { x, z } = placed.position;
          drag.current = { kind: "furniture", id: placed.id, grab: { x: raw.x - x, y: raw.y - z } };
          return;
        }
        if (!hit) {
          s.select(null);
          drag.current = { kind: "pan", start: screen, view };
          return;
        }
        selectHit(hit);
        s.beginDrag();
        if (hit.kind === "vertex") drag.current = { kind: "vertex", from: hit.point };
        else if (hit.kind === "wall") drag.current = { kind: "wall", id: hit.id, start: raw };
        else if (hit.kind === "opening") {
          const o = floor.openings.find((x) => x.id === hit.id)!;
          drag.current = { kind: "opening", id: o.id, wallId: o.wallId };
        }
        return;
      }
      case "split": {
        const hit = hitTest(raw, floor, tolerance, false);
        if (hit?.kind === "wall") s.apply(splitWall(plan, hit.id, raw));
        return;
      }
      case "delete": {
        const hit = hitTest(raw, floor, tolerance, false);
        const item = !hit || hit.kind === "room" ? furnitureAt(raw, furniture) : null;
        if (item) s.apply(deleteFurniture(plan, item));
        else if (hit?.kind === "opening") s.apply(deleteOpening(plan, hit.id));
        else if (hit?.kind === "wall") s.apply(deleteWall(plan, hit.id));
        return;
      }
      case "door":
      case "window": {
        const near = nearestWall(raw, floor, Math.max(0.5, tolerance * 2));
        if (!near) return;
        const res = addOpening(plan, near.wallId, tool, near.offset);
        if (!s.apply(res))
          s.apply({ plan, warnings: ["Bu duvara sığmıyor ya da başka bir boşlukla çakışıyor."] });
        return;
      }
      case "room": {
        const hit = hitTest(raw, floor, tolerance, false);
        const room = hit?.kind === "room" ? hit : null;
        s.select(room ? { kind: "room", id: room.id } : null);
        return;
      }
      case "calibrate": {
        const p = doSnap(raw, alt).point;
        s.setCalibration(calibration.length >= 2 ? [p] : [...calibration, p]);
        return;
      }
    }
  };

  const selectHit = (hit: Hit) => {
    const s = store();
    if (hit.kind === "wall" || hit.kind === "opening" || hit.kind === "room") {
      s.select({ kind: hit.kind, id: hit.id });
    }
  };

  const onMove = (e: Konva.KonvaEventObject<PointerEvent>) => {
    const raw = worldAt();
    const screen = stageRef.current?.getPointerPosition();
    if (!raw || !screen) return;
    const d = drag.current;
    const s = store();
    const alt = e.evt.altKey;
    if (d?.kind === "pan") {
      s.setView({
        ...d.view,
        x: d.view.x + screen.x - d.start.x,
        y: d.view.y + screen.y - d.start.y,
      });
      return;
    }
    const base = s.dragBase;
    if (d && base) {
      if (d.kind === "vertex") {
        const p = doSnap(raw, alt, d.from);
        setSnap(p);
        s.dragTo(moveVertex(base, d.from, p.point));
      } else if (d.kind === "wall") {
        const delta = snapToGrid(sub2(raw, d.start));
        s.dragTo(moveWall(base, d.id, delta));
      } else if (d.kind === "opening") {
        const w = floorOf(base).walls.find((x) => x.id === d.wallId);
        if (w) {
          const t = projectOffset(raw, w.a, w.b);
          s.dragTo(moveOpening(base, d.id, Math.round(t / 0.05) * 0.05));
        }
      } else if (d.kind === "furniture") {
        const to = sub2(raw, d.grab);
        const res = placeFurniture(base, d.id, { x: to.x, z: to.y }, catalog, !alt);
        setColliding(res.colliding ? d.id : null);
        s.dragTo(res);
      }
      return;
    }
    setPointer(raw);
    if (tool === "wall" || tool === "calibrate") setSnap(doSnap(raw, alt));
    else setSnap(null);
  };

  const onUp = () => {
    const d = drag.current;
    drag.current = null;
    if (d && d.kind !== "pan") {
      const s = store();
      // As in 3D, an item cannot be left inside a wall or another item.
      if (colliding && s.dragBase)
        s.dragTo({
          plan: s.dragBase,
          warnings: ["Orada duvara ya da başka bir eşyaya giriyor; yerine döndü."],
        });
      s.endDrag();
    }
    setColliding(null);
    setSnap(null);
  };

  const onWheel = (e: Konva.KonvaEventObject<WheelEvent>) => {
    e.evt.preventDefault();
    const screen = stageRef.current?.getPointerPosition();
    if (!screen) return;
    const factor = Math.exp(-e.evt.deltaY * 0.0015);
    store().setView(zoomAt(view, screen, factor));
  };

  // ---- Render helpers -----------------------------------------------------------------------
  const pts = (poly: readonly Vec2[]) => poly.flatMap((p) => [p.x, p.y]);
  const px = (n: number) => n / view.scale; // screen pixels → metres inside the world group
  const sel = selection;

  const previewEnd = tool === "wall" && chain && snap ? snap.point : null;
  const openingPreview = (() => {
    if ((tool !== "door" && tool !== "window") || !pointer) return null;
    const near = nearestWall(pointer, floor, Math.max(0.5, tolerance * 2));
    if (!near) return null;
    const w = wallsById.get(near.wallId)!;
    const d = OPENING_DEFAULTS[tool];
    const off = Math.min(wallLength(w) - d.width / 2, Math.max(d.width / 2, near.offset));
    return openingSymbol(w, {
      id: "preview",
      wallId: w.id,
      type: tool,
      offset: off,
      width: d.width,
      height: d.height,
      sill: d.sill,
      swing: d.swing,
      swingSide: "front",
    });
  })();

  const selectedWall = sel?.kind === "wall" ? wallsById.get(sel.id) : undefined;
  const cursor = cursorFor(tool, panKey);

  return (
    <Stage
      ref={stageRef}
      width={width}
      height={height}
      onPointerDown={onDown}
      onPointerMove={onMove}
      onPointerUp={onUp}
      onPointerLeave={() => setPointer(null)}
      onWheel={onWheel}
      onContextMenu={(e) => e.evt.preventDefault()}
      onDblClick={() => setChain(null)}
      style={{ cursor, background: "#eef4f1" }}
    >
      <Layer listening={false}>
        <Group x={view.x} y={view.y} scaleX={view.scale} scaleY={view.scale}>
          <Grid view={view} width={width} height={height} />
          {image && plan.source.pixelsPerMeter && (
            <KImage
              image={image}
              x={plan.source.imageTransform?.x ?? 0}
              y={plan.source.imageTransform?.y ?? 0}
              rotation={plan.source.imageTransform?.rotation ?? 0}
              scaleX={1 / plan.source.pixelsPerMeter}
              scaleY={1 / plan.source.pixelsPerMeter}
              opacity={imageOpacity}
            />
          )}
          {floor.rooms.map((r) => (
            <Line
              key={r.id}
              points={pts(r.polygon)}
              closed
              fill={sel?.kind === "room" && sel.id === r.id ? COLORS.roomSelected : COLORS.room}
            />
          ))}
          <FurnitureShapes
            drawn={furniture}
            pixel={px(1)}
            selected={sel?.kind === "furniture" ? sel.id : null}
            collidingId={colliding}
          />
          {[...footprints.values()].map((f) => {
            const selected = sel?.kind === "wall" && sel.id === f.wall.id;
            const low = (f.wall.confidence ?? 1) < 0.6;
            return (
              <Line
                key={f.wall.id}
                points={pts(f.polygon)}
                closed
                fill={selected ? COLORS.wallSelected : low ? COLORS.wallLow : COLORS.wall}
              />
            );
          })}
          {floor.openings.map((o) => {
            const w = wallsById.get(o.wallId);
            if (!w) return null;
            const selected = sel?.kind === "opening" && sel.id === o.id;
            return (
              <OpeningShape key={o.id} sym={openingSymbol(w, o)} px={px} selected={selected} />
            );
          })}
          {openingPreview && <OpeningShape sym={openingPreview} px={px} selected preview />}
          {chain && previewEnd && (
            <Line
              points={[chain.last.x, chain.last.y, previewEnd.x, previewEnd.y]}
              stroke={COLORS.preview}
              strokeWidth={px(3)}
              dash={[px(8), px(5)]}
            />
          )}
          {snap?.guideFrom && snap.point && (
            <Line
              points={[snap.guideFrom.x, snap.guideFrom.y, snap.point.x, snap.point.y]}
              stroke="#3fb594"
              strokeWidth={px(1)}
            />
          )}
          {calibration.length > 0 && (
            <Line
              points={pts(
                calibration.length === 1 && snap ? [calibration[0]!, snap.point] : calibration,
              )}
              stroke="#9333ea"
              strokeWidth={px(2)}
              dash={[px(6), px(4)]}
            />
          )}
          {ends.map((p, i) => (
            <Circle key={i} x={p.x} y={p.y} radius={px(5)} fill={COLORS.open} />
          ))}
          {tool === "select" &&
            floor.walls
              .flatMap((w) => [w.a, w.b])
              .map((p, i) => (
                <Rect
                  key={i}
                  x={p.x - px(4)}
                  y={p.y - px(4)}
                  width={px(8)}
                  height={px(8)}
                  fill="#ffffff"
                  stroke={COLORS.wallSelected}
                  strokeWidth={px(1.5)}
                />
              ))}
          {snap && snap.kind !== "free" && (
            <Circle
              x={snap.point.x}
              y={snap.point.y}
              radius={px(snap.kind === "endpoint" ? 7 : 5)}
              stroke={
                snap.kind === "endpoint"
                  ? "#16a34a"
                  : snap.kind === "wall"
                    ? "#f59e0b"
                    : COLORS.preview
              }
              strokeWidth={px(2)}
            />
          )}
        </Group>
        {/* Screen-space labels (constant size). */}
        {floor.rooms.map((r) => {
          const c = toScreen(view, labelPoint(r.polygon));
          return (
            <Group key={r.id} x={c.x} y={c.y}>
              <Text
                fontFamily={FONT}
                text={t(r.name)}
                fontSize={15}
                fontStyle="bold"
                fill="#10332b"
                {...HALO}
                align="center"
                width={140}
                offsetX={70}
                offsetY={14}
              />
              <Text
                fontFamily={FONT}
                text={formatArea(Math.abs(polygonArea(r.polygon)))}
                fontSize={13}
                fill="#4c665d"
                {...HALO}
                align="center"
                width={140}
                offsetX={70}
                offsetY={-2}
              />
            </Group>
          );
        })}
        {selectedWall && <WallDims wall={selectedWall} view={view} />}
        {chain && previewEnd && (
          <LengthLabel a={chain.last} b={previewEnd} view={view} typed={lengthInput} />
        )}
        {calibration.length === 2 && (
          <LengthLabel a={calibration[0]!} b={calibration[1]!} view={view} typed="" />
        )}
      </Layer>
    </Stage>
  );
}

function OpeningShape({
  sym,
  px,
  selected,
  preview,
}: {
  sym: ReturnType<typeof openingSymbol>;
  px: (n: number) => number;
  selected: boolean;
  preview?: boolean;
}) {
  const stroke = selected ? COLORS.wallSelected : "#1d3b33";
  const flat = (ps: readonly Vec2[]) => ps.flatMap((p) => [p.x, p.y]);
  return (
    <Group opacity={preview ? 0.6 : 1}>
      <Line
        points={flat(sym.gap)}
        closed
        fill={COLORS.floorCut}
        stroke={stroke}
        strokeWidth={px(1)}
      />
      {sym.glass?.map((g, i) => (
        <Line key={i} points={flat(g)} stroke={stroke} strokeWidth={px(1.5)} />
      ))}
      {sym.leaf && <Line points={flat(sym.leaf)} stroke={stroke} strokeWidth={px(2)} />}
      {sym.arc && (
        <Arc
          x={sym.arc.center.x}
          y={sym.arc.center.y}
          innerRadius={sym.arc.radius}
          outerRadius={sym.arc.radius}
          angle={sym.arc.angle}
          rotation={sym.arc.rotation}
          stroke={stroke}
          strokeWidth={px(1)}
          dash={[px(4), px(3)]}
        />
      )}
    </Group>
  );
}

function Grid({ view, width, height }: { view: ViewTransform; width: number; height: number }) {
  return (
    <Shape
      sceneFunc={(ctx) => {
        const tl = toWorld(view, { x: 0, y: 0 });
        const br = toWorld(view, { x: width, y: height });
        // 1 m lines, plus 0.5 m when zoomed in; every 5 m darker.
        const step = view.scale > 80 ? 0.5 : view.scale > 20 ? 1 : 5;
        const lw = 1 / view.scale;
        for (const major of [false, true]) {
          ctx.beginPath();
          const s = major ? 5 : step;
          for (let x = Math.floor(tl.x / s) * s; x <= br.x; x += s) {
            ctx.moveTo(x, tl.y);
            ctx.lineTo(x, br.y);
          }
          for (let y = Math.floor(tl.y / s) * s; y <= br.y; y += s) {
            ctx.moveTo(tl.x, y);
            ctx.lineTo(br.x, y);
          }
          ctx.strokeStyle = major ? COLORS.gridMajor : COLORS.grid;
          ctx.lineWidth = lw;
          ctx.stroke();
        }
      }}
    />
  );
}

function WallDims({ wall, view }: { wall: Floor["walls"][number]; view: ViewTransform }) {
  const a = toScreen(view, wall.a);
  const b = toScreen(view, wall.b);
  const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
  const text = `${formatMeters(wallLength(wall))} · ${Math.round(wall.thickness * 100)} cm`;
  return <Badge x={mid.x} y={mid.y - 22} text={text} />;
}

function LengthLabel({
  a,
  b,
  view,
  typed,
}: {
  a: Vec2;
  b: Vec2;
  view: ViewTransform;
  typed: string;
}) {
  const sa = toScreen(view, a);
  const sb = toScreen(view, b);
  const text = typed
    ? `${getLang() === "tr" ? typed.replace(".", ",") : typed} m ⏎`
    : formatMeters(distance(a, b));
  return <Badge x={(sa.x + sb.x) / 2} y={(sa.y + sb.y) / 2 - 22} text={text} highlight={!!typed} />;
}

function Badge({
  x,
  y,
  text,
  highlight,
}: {
  x: number;
  y: number;
  text: string;
  highlight?: boolean;
}) {
  const w = text.length * 7 + 12;
  return (
    <Group x={x} y={y}>
      <Rect
        x={-w / 2}
        y={-10}
        width={w}
        height={20}
        cornerRadius={4}
        fill={highlight ? "#0b8a69" : "#10332b"}
        opacity={0.85}
      />
      <Text
        fontFamily={FONT}
        text={text}
        fontSize={12}
        fill="#ffffff"
        width={w}
        align="center"
        x={-w / 2}
        y={-6}
      />
    </Group>
  );
}

function useBackgroundImage(src: string | undefined) {
  const [loaded, setLoaded] = useState<{ src: string; img: HTMLImageElement } | null>(null);
  useEffect(() => {
    if (!src) return;
    const el = new window.Image();
    el.onload = () => setLoaded({ src, img: el });
    el.src = src;
    return () => {
      el.onload = null;
    };
  }, [src]);
  return src && loaded?.src === src ? loaded.img : null;
}

const sub2 = (a: Vec2, b: Vec2): Vec2 => ({ x: a.x - b.x, y: a.y - b.y });

function projectOffset(p: Vec2, a: Vec2, b: Vec2) {
  const d = sub2(b, a);
  const len = Math.hypot(d.x, d.y) || 1;
  return ((p.x - a.x) * d.x + (p.y - a.y) * d.y) / len;
}

function cursorFor(tool: Tool, panning: boolean) {
  if (panning) return "grab";
  return tool === "select" || tool === "room" ? "default" : "crosshair";
}
