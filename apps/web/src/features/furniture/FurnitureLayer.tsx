import {
  furnitureObstacles,
  footprint,
  footprintCorners,
  resolvePose,
  roomAt,
  snapAngle,
  stretchedSpec,
  wallDistances,
  wallFaces,
  wrapAngle,
  type Floor,
  type FurnitureInstance,
  type PlacedItem,
  type PlacementContext,
} from "@ev3d/plan-core";
import { Html, Line } from "@react-three/drei";
import { useFrame, useThree, type ThreeEvent } from "@react-three/fiber";
import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import {
  BoxGeometry,
  DoubleSide,
  EdgesGeometry,
  Euler,
  Matrix4,
  Quaternion,
  Vector3,
  type Group,
  type InstancedMesh,
} from "three";
import { buildupLoading } from "../viewer/buildup/buildup";
import { loadCatalog, type Catalog, type CatalogItem } from "./catalog";
import { useFurnitureStore, type Preview } from "./furnitureStore";
import { itemMotion } from "./itemMotion";
import { collidingMaterial, loadModel, variantMaterial, type Model } from "./models";
import {
  clearFurnitureBridge,
  rayToPlane,
  setFurnitureBridge,
  type FurnitureBridge,
} from "./placement";

/**
 * From this many copies of the same item (and materials) on, one InstancedMesh per part. The
 * doc requires instancing above 3 copies; batching pairs too keeps the 50-item scene in budget.
 */
export const INSTANCE_MIN = 2;
const SELECT_COLOR = "#2563eb";
const COLLIDE_COLOR = "#dc2626";

interface LayerProps {
  floor: Floor;
  wallHeight: number;
  /** Selection and dragging (maket and kuşbakışı modes). */
  editable: boolean;
}

/** All furniture of a floor, plus the selection gizmo and drag handling. */
export function FurnitureLayer({ floor, wallHeight, editable }: LayerProps) {
  const [catalog, setCatalog] = useState<Catalog | null>(null);
  useEffect(() => {
    let alive = true;
    loadCatalog()
      .then((c) => alive && setCatalog(c))
      .catch((err: unknown) => console.warn("Katalog yüklenemedi:", err));
    return () => {
      alive = false;
    };
  }, []);
  if (!catalog) return null;
  return <Layer catalog={catalog} floor={floor} wallHeight={wallHeight} editable={editable} />;
}

function Layer({ catalog, floor, wallHeight, editable }: LayerProps & { catalog: Catalog }) {
  const items = useFurnitureStore((s) => s.history.present);
  const selectedId = useFurnitureStore((s) => s.selectedId);
  const preview = useFurnitureStore((s) => s.preview);
  const byId = useMemo(() => new Map(catalog.items.map((i) => [i.id, i])), [catalog]);
  const models = useModels(items, byId);

  const faces = useMemo(() => wallFaces(floor.walls), [floor.walls]);
  const solids = useMemo(
    () => furnitureObstacles(floor.walls, floor.openings),
    [floor.walls, floor.openings],
  );
  const placed = useMemo(() => toPlaced(items, byId), [items, byId]);
  const ctx = useMemo<PlacementContext>(
    () => ({ faces, solids, others: placed, wallHeight }),
    [faces, solids, placed, wallHeight],
  );

  // The selected (or dragged) item is drawn on its own; the rest is batched.
  const solo = preview?.id ?? selectedId;
  const groups = useMemo(() => {
    const g = new Map<string, FurnitureInstance[]>();
    for (const f of items) {
      if (f.id === solo || !byId.has(f.catalogId)) continue;
      const key = `${f.catalogId}|${JSON.stringify(f.materialOverrides)}`;
      const list = g.get(key);
      if (list) list.push(f);
      else g.set(key, [f]);
    }
    return [...g.values()];
  }, [items, solo, byId]);

  const onDown = useDrag({ catalog: byId, ctx, editable, rooms: floor.rooms });
  useBridge({ byId, ctx, floor });

  const soloItem = solo ? items.find((f) => f.id === solo) : undefined;
  const soloSpec = soloItem ? byId.get(soloItem.catalogId) : undefined;
  const soloModel = soloSpec ? models.get(soloSpec.model) : undefined;
  const pose = soloItem && preview?.id === soloItem.id ? preview : null;

  return (
    <group name="furniture">
      {groups.map((list) => {
        const spec = byId.get(list[0]!.catalogId)!;
        const model = models.get(spec.model);
        if (!model) return null;
        return list.length >= INSTANCE_MIN ? (
          <Instanced
            key={`${list[0]!.catalogId}|${JSON.stringify(list[0]!.materialOverrides)}`}
            items={list}
            model={model}
            catalog={catalog}
            onDown={onDown}
          />
        ) : (
          list.map((f) => (
            <Item key={f.id} item={f} model={model} catalog={catalog} onDown={onDown} />
          ))
        );
      })}
      {soloItem && soloSpec && soloModel && (
        <>
          <Item
            item={soloItem}
            model={soloModel}
            catalog={catalog}
            onDown={onDown}
            pose={pose ?? undefined}
            colliding={pose?.colliding}
          />
          {editable && (
            <Selection
              item={soloItem}
              spec={stretchedSpec(soloSpec, soloItem.stretch)}
              pose={pose}
              ctx={ctx}
              onRotateDown={onDown}
            />
          )}
        </>
      )}
    </group>
  );
}

// ---------------------------------------------------------------------------
// Rendering
// ---------------------------------------------------------------------------

function useModels(items: readonly FurnitureInstance[], byId: Map<string, CatalogItem>) {
  const [models, setModels] = useState(() => new Map<string, Model>());
  const invalidate = useThree((s) => s.invalidate);
  const urls = useMemo(
    () => [...new Set(items.map((f) => byId.get(f.catalogId)?.model).filter(Boolean))] as string[],
    [items, byId],
  );
  useEffect(() => {
    buildupLoading.models = urls.filter((url) => !models.has(url)).length;
    let alive = true;
    for (const url of urls) {
      if (models.has(url)) continue;
      const spec = [...byId.values()].find((i) => i.model === url);
      loadModel(url, !spec || !castsShadow(spec))
        .then((m) => {
          if (!alive) return;
          setModels((prev) => new Map(prev).set(url, m));
          invalidate();
        })
        .catch((err: unknown) => console.warn(`Model yüklenemedi (${url}):`, err));
    }
    return () => {
      alive = false;
    };
  }, [urls, models, byId, invalidate]);
  return models;
}

/**
 * Only tall floor items cast sun shadows (draw call budget: every caster is drawn again in the
 * shadow pass). Low and small items are grounded by ambient occlusion instead.
 */
const castsShadow = (spec: CatalogItem) =>
  spec.placement === "floor" && spec.dimensions.h >= SHADOW_MIN_HEIGHT;
const SHADOW_MIN_HEIGHT = 0.35;

type DownHandler = (e: ThreeEvent<PointerEvent>, id: string, kind: "move" | "rotate") => void;

const matrixOf = (
  x: number,
  y: number,
  z: number,
  rotationY: number,
  scale: number,
  stretch = 1,
  out = new Matrix4(),
) =>
  out.compose(
    new Vector3(x, y, z),
    new Quaternion().setFromEuler(new Euler(0, rotationY, 0)),
    new Vector3(scale * stretch, scale, scale),
  );

interface ItemProps {
  item: FurnitureInstance;
  model: Model;
  catalog: Catalog;
  onDown: DownHandler;
  pose?: Preview;
  colliding?: boolean;
}

const Item = memo(function Item({ item, model, catalog, onDown, pose, colliding }: ItemProps) {
  const p = pose ?? { ...item.position, rotationY: item.rotationY };
  const ref = useRef<Group>(null);
  const moved = useRef(false);
  const stretch = item.stretch ?? 1;
  useFrame(() => {
    const m = itemMotion(item.id);
    const g = ref.current;
    if (!g || (!m && !moved.current)) return;
    moved.current = !!m;
    const k = item.scale * (m?.scale ?? 1);
    g.scale.set(k * stretch, k, k);
    g.position.y = p.y + (m?.lift ?? 0);
  });
  return (
    <group
      ref={ref}
      position={[p.x, p.y, p.z]}
      rotation-y={p.rotationY}
      scale={[item.scale * stretch, item.scale, item.scale]}
      userData={{ furnitureId: item.id }}
      onPointerDown={(e) => onDown(e, item.id, "move")}
    >
      {model.parts.map((part, i) => {
        const base = variantMaterial(
          part.material,
          item.materialOverrides[part.slot],
          catalog.materials[item.materialOverrides[part.slot] ?? ""],
        );
        return (
          <mesh
            key={i}
            geometry={part.geometry}
            material={colliding ? collidingMaterial(base) : base}
            matrix={part.matrix}
            matrixAutoUpdate={false}
            castShadow={part.castShadow}
            receiveShadow
          />
        );
      })}
    </group>
  );
});

function Instanced({
  items,
  model,
  catalog,
  onDown,
}: {
  items: FurnitureInstance[];
  model: Model;
  catalog: Catalog;
  onDown: DownHandler;
}) {
  const overrides = items[0]!.materialOverrides;
  return (
    <>
      {model.parts.map((part, i) => (
        <InstancedPart
          key={`${i}-${items.length}`}
          items={items}
          geometry={part.geometry}
          material={variantMaterial(
            part.material,
            overrides[part.slot],
            catalog.materials[overrides[part.slot] ?? ""],
          )}
          partMatrix={part.matrix}
          castShadow={part.castShadow}
          onDown={onDown}
        />
      ))}
    </>
  );
}

/** Writes the instance matrices, with each item's current motion. */
function placeInstances(
  mesh: InstancedMesh,
  items: readonly FurnitureInstance[],
  partMatrix: Matrix4,
) {
  const m = new Matrix4();
  items.forEach((f, i) => {
    const { scale, lift } = itemMotion(f.id) ?? { scale: 1, lift: 0 };
    const { x, y, z } = f.position;
    matrixOf(x, y + lift, z, f.rotationY, f.scale * scale, f.stretch, m);
    mesh.setMatrixAt(i, m.multiply(partMatrix));
  });
  mesh.instanceMatrix.needsUpdate = true;
}

function InstancedPart({
  items,
  geometry,
  material,
  partMatrix,
  castShadow,
  onDown,
}: {
  items: FurnitureInstance[];
  geometry: Model["parts"][number]["geometry"];
  material: Model["parts"][number]["material"];
  partMatrix: Matrix4;
  castShadow: boolean;
  onDown: DownHandler;
}) {
  const ref = useRef<InstancedMesh>(null);
  const invalidate = useThree((s) => s.invalidate);
  useLayoutEffect(() => {
    const mesh = ref.current;
    if (!mesh) return;
    placeInstances(mesh, items, partMatrix);
    mesh.computeBoundingSphere();
    invalidate();
  }, [items, partMatrix, invalidate]);
  const moved = useRef(false);
  useFrame(() => {
    const moving = items.some((f) => itemMotion(f.id));
    if (!ref.current || (!moving && !moved.current)) return;
    moved.current = moving;
    placeInstances(ref.current, items, partMatrix);
  });
  return (
    <instancedMesh
      ref={ref}
      args={[geometry, material, items.length]}
      castShadow={castShadow}
      receiveShadow
      onPointerDown={(e) => {
        if (e.instanceId !== undefined && items[e.instanceId])
          onDown(e, items[e.instanceId]!.id, "move");
      }}
    />
  );
}

// ---------------------------------------------------------------------------
// Selection gizmo: footprint, box edges, rotation ring, distance lines
// ---------------------------------------------------------------------------

function Selection({
  item,
  spec,
  pose,
  ctx,
  onRotateDown,
}: {
  item: FurnitureInstance;
  spec: CatalogItem;
  pose: Preview | null;
  ctx: PlacementContext;
  onRotateDown: DownHandler;
}) {
  const p = pose ?? { ...item.position, rotationY: item.rotationY, colliding: false };
  const color = p.colliding ? COLLIDE_COLOR : SELECT_COLOR;
  const k = item.scale;
  const { w, d, h } = spec.dimensions;
  const fp = footprint({ x: p.x, z: p.z }, p.rotationY, spec, k);
  const corners = footprintCorners(fp).map((c) => [c.x, 0.015, c.y] as [number, number, number]);
  const edges = useMemo(() => new EdgesGeometry(new BoxGeometry(w, h, d)), [w, h, d]);
  const ring = Math.hypot(w, d) * k * 0.5 + 0.25;
  const lines = spec.placement === "floor" ? wallDistances(fp, ctx.solids, 4) : [];

  return (
    <>
      <Line points={[...corners, corners[0]!]} color={color} lineWidth={2} depthTest={false} />
      <lineSegments
        geometry={edges}
        position={[p.x, p.y + (h * k) / 2, p.z]}
        rotation-y={p.rotationY}
        scale={k}
      >
        <lineBasicMaterial color={color} depthTest={false} transparent opacity={0.8} />
      </lineSegments>
      {!item.locked && spec.placement !== "wall" && (
        <mesh
          position={[p.x, 0.02, p.z]}
          rotation-x={-Math.PI / 2}
          onPointerDown={(e) => onRotateDown(e, item.id, "rotate")}
          name="rotate-handle"
        >
          <ringGeometry args={[ring - 0.05, ring + 0.05, 64]} />
          <meshBasicMaterial
            color={color}
            side={DoubleSide}
            transparent
            opacity={0.55}
            depthTest={false}
          />
        </mesh>
      )}
      {lines.map((l) => (
        <group key={l.side}>
          <Line
            points={[
              [l.from.x, 0.03, l.from.y],
              [l.to.x, 0.03, l.to.y],
            ]}
            color="#0f172a"
            lineWidth={1.5}
            dashed
            dashSize={0.08}
            gapSize={0.05}
            depthTest={false}
          />
          <Html
            position={[(l.from.x + l.to.x) / 2, 0.05, (l.from.y + l.to.y) / 2]}
            center
            style={{ pointerEvents: "none" }}
          >
            <span
              className="rounded bg-slate-900/80 px-1 text-[11px] whitespace-nowrap text-white"
              data-testid={`distance-${l.side}`}
            >
              {Math.round(l.distance * 100)} cm
            </span>
          </Html>
        </group>
      ))}
    </>
  );
}

// ---------------------------------------------------------------------------
// Dragging and rotating
// ---------------------------------------------------------------------------

function toPlaced(items: readonly FurnitureInstance[], byId: Map<string, CatalogItem>) {
  const out: PlacedItem[] = [];
  for (const f of items) {
    const spec = byId.get(f.catalogId);
    if (spec)
      out.push({
        id: f.id,
        position: f.position,
        rotationY: f.rotationY,
        scale: f.scale,
        spec: stretchedSpec(spec, f.stretch),
      });
  }
  return out;
}

function useDrag({
  catalog,
  ctx,
  editable,
  rooms,
}: {
  catalog: Map<string, CatalogItem>;
  ctx: PlacementContext;
  editable: boolean;
  rooms: Floor["rooms"];
}): DownHandler {
  const { camera, gl, controls, invalidate } = useThree();
  const live = useRef({ ctx, catalog, rooms, camera, controls });
  useLayoutEffect(() => {
    live.current = { ctx, catalog, rooms, camera, controls };
  });

  return (e, id, kind) => {
    if (!editable || e.button !== 0) return;
    e.stopPropagation();
    const store = useFurnitureStore.getState();
    store.select(id);
    invalidate();
    const item = store.history.present.find((f) => f.id === id);
    const model = item && catalog.get(item.catalogId);
    if (!item || !model || item.locked) return;
    const spec = stretchedSpec(model, item.stretch);

    const ctrl = live.current.controls as { enabled: boolean } | null;
    if (ctrl) ctrl.enabled = false;
    const planeY = e.point.y;
    const grab = { x: e.point.x - item.position.x, z: e.point.z - item.position.z };
    const center = new Vector3(item.position.x, 0, item.position.z);
    const startAngle = Math.atan2(e.point.x - center.x, e.point.z - center.z);
    const start = { x: e.clientX, y: e.clientY };
    let moved = false;
    let last: Preview | null = null;

    const onMove = (ev: PointerEvent) => {
      if (!moved && Math.hypot(ev.clientX - start.x, ev.clientY - start.y) < 4) return;
      moved = true;
      const { ctx: c, camera: cam } = live.current;
      const hit = rayToPlane(ev.clientX, ev.clientY, gl.domElement, cam, planeY);
      if (!hit) return;
      let pose;
      if (kind === "rotate") {
        const a = Math.atan2(hit.x - center.x, hit.z - center.z);
        const raw = wrapAngle(item.rotationY + (a - startAngle));
        const rotationY = ev.shiftKey ? raw : snapAngle(raw);
        pose = resolvePose(id, spec, { x: item.position.x, z: item.position.z, rotationY }, c, {
          snap: false,
          scale: item.scale,
        });
      } else {
        pose = resolvePose(
          id,
          spec,
          { x: hit.x - grab.x, z: hit.z - grab.z, rotationY: item.rotationY },
          c,
          { snap: !ev.altKey, scale: item.scale },
        );
      }
      last = {
        id,
        x: pose.x,
        y: pose.y,
        z: pose.z,
        rotationY: pose.rotationY,
        colliding: pose.colliding,
      };
      useFurnitureStore.getState().setPreview(last);
      invalidate();
    };
    const onUp = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
      if (ctrl) ctrl.enabled = true;
      const s = useFurnitureStore.getState();
      if (last && !last.colliding) {
        s.update(id, {
          position: { x: last.x, y: last.y, z: last.z },
          rotationY: last.rotationY,
          roomId: roomAt(last, live.current.rooms),
        });
      } else {
        // Colliding drop: back to where it was.
        s.setPreview(null);
      }
      invalidate();
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
  };
}

/** Lets HTML panels place items at a screen point or at the view centre. */
function useBridge({
  byId,
  ctx,
  floor,
}: {
  byId: Map<string, CatalogItem>;
  ctx: PlacementContext;
  floor: Floor;
}) {
  const { camera, gl, invalidate } = useThree();
  useEffect(() => {
    const bridge: FurnitureBridge = {
      catalog: byId,
      ctx,
      rooms: floor.rooms,
      walls: floor.walls,
      openings: floor.openings,
      wallHeight: ctx.wallHeight,
      toFloor: (x, y) => {
        const p = rayToPlane(x, y, gl.domElement, camera, 0);
        return p && { x: p.x, z: p.z };
      },
      viewCenter: () => {
        const r = gl.domElement.getBoundingClientRect();
        const p = rayToPlane(r.left + r.width / 2, r.top + r.height / 2, gl.domElement, camera, 0);
        return p && { x: p.x, z: p.z };
      },
      canvas: gl.domElement,
      invalidate,
    };
    setFurnitureBridge(bridge);
    return () => clearFurnitureBridge(bridge);
  }, [byId, ctx, floor, camera, gl, invalidate]);
}
