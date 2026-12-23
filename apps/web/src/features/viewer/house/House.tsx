import { facades, labelPoint, type Floor } from "@ev3d/plan-core";
import { useFrame, useThree, type ThreeEvent } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import type { Mesh } from "three";
import {
  buildBaseboardsGeometry,
  buildRoomSurface,
  buildWallsGeometry,
  thresholdStrips,
} from "./buildGeometry";
import { useFurnitureStore } from "@/features/furniture/furnitureStore";
import { useViewerStore } from "@/store/viewerStore";
import { buildupNow } from "../buildup/buildup";
import { vertexTags } from "./buildGeometry";
import { Deformer, FloorReveal } from "./deform";
import { doorTarget, doorValue, moveDoor, onDoorMoved, stepDoors } from "./doors";
import { buildJoinery, solidJoinery } from "./joinery";
import { ceilingMaterial, floorMaterial, joineryMaterial, wallMaterial } from "./materials";
import { stepWallView, wallKeep } from "./wallView";

interface HouseProps {
  floor: Floor;
  wallHeight: number;
  /** Ceilings are hidden in the dollhouse (maket) view. */
  showCeiling?: boolean;
}

/** One floor of the house generated from PlanJSON: walls, floors, ceilings and baseboards. */
export function House({ floor, wallHeight, showCeiling = false }: HouseProps) {
  const geometries = useMemo(() => {
    const byMaterial = new Map<string, Floor["rooms"]>();
    for (const room of floor.rooms) {
      byMaterial.set(room.floorMaterial, [...(byMaterial.get(room.floorMaterial) ?? []), room]);
    }
    const strips = thresholdStrips(floor);
    const indoor = floor.rooms.filter((r) => r.type !== "balcony");
    const joinery = buildJoinery(floor);
    const { white, dark, groove, glass } = joinery.geometries;
    const baseboard = buildBaseboardsGeometry(floor);
    const solid = solidJoinery({ white, dark, groove, baseboard });
    for (const g of [white, dark, groove, baseboard]) g.dispose();
    return {
      walls: buildWallsGeometry(floor),
      floors: [...byMaterial].map(([material, rooms]) => ({
        material,
        rooms,
        geometry: buildRoomSurface(
          rooms,
          floor.walls,
          0,
          "up",
          strips.filter((s) => rooms.some((r) => r.id === s.roomId)),
        ),
      })),
      ceiling: buildRoomSurface(indoor, floor.walls, wallHeight, "down", [], false),
      solid,
      glass,
      pieces: joinery.pieces,
    };
  }, [floor, wallHeight]);

  useEffect(
    () => () => {
      geometries.walls.geometry.dispose();
      geometries.solid?.dispose();
      geometries.glass.dispose();
      geometries.ceiling.dispose();
      for (const f of geometries.floors) f.geometry.dispose();
    },
    [geometries],
  );

  // Moving parts are written into the merged geometry, which stays one draw call per material.
  const parts = useMemo(() => {
    const walls = new Map(floor.walls.map((w, i) => [w.id, i]));
    const { pieces } = geometries;
    return {
      walls: new Deformer(geometries.walls.geometry),
      joinery: [geometries.solid, geometries.glass]
        .filter((g) => g !== null)
        .map((g) => new Deformer(g, pieces, walls)),
      floors: geometries.floors.map((f) => ({
        rooms: f.rooms,
        reveal: new FloorReveal(
          f.geometry,
          f.rooms.map((r) => labelPoint(r.polygon)),
        ),
      })),
    };
  }, [floor, geometries]);
  const invalidate = useThree((s) => s.invalidate);
  const outer = useMemo(() => facades(floor), [floor]);
  const dirty = useRef(true);
  useEffect(() => {
    // New geometry has whole walls and open doors; bring it to where they are.
    dirty.current = true;
    invalidate();
    return onDoorMoved(() => {
      dirty.current = true;
      invalidate();
    });
  }, [parts, invalidate]);
  /** Moves the walls to where the view wants them; true while they move. */
  const stepWalls = (camera: { x: number; y: number; z: number }, delta: number) => {
    const { mode, photo, qa, show, exporting, wallView } = useViewerStore.getState();
    // A photo shows the house as it stood.
    if (photo) return false;
    const build = buildupNow();
    const free = !show || (build !== null && build.t >= build.timeline.total);
    const view = mode === "orbit" && free && !qa && !exporting ? wallView : "full";
    return stepWallView({ view, walls: floor.walls, facades: outer, camera }, delta);
  };
  // Anything that changes the wanted walls needs a frame to start moving them.
  useEffect(
    () =>
      useViewerStore.subscribe((s, old) => {
        if (s.wallView !== old.wallView || s.mode !== old.mode || s.show !== old.show) invalidate();
      }),
    [invalidate],
  );
  const first = useRef(true);
  const moved = useRef(false);
  useFrame(({ camera }, delta) => {
    const build = buildupNow();
    const dt = Math.min(delta, 0.05);
    const { exporting } = useViewerStore.getState();
    const walls = stepWalls(camera.position, exporting || first.current ? Infinity : dt);
    first.current = false;
    const changed = dirty.current || walls;
    const doors = stepDoors(dt) || changed;
    dirty.current = false;
    if (doors) invalidate();
    const keep = (i: number) => wallKeep(floor.walls[i]!);
    if (!build && !moved.current) {
      if (changed) parts.walls.apply({ keep });
      if (doors) for (const j of parts.joinery) j.apply({ open: doorValue, keep });
      return;
    }
    // One more pass after the last frame puts everything exactly in its place.
    moved.current = !!build;
    const rise = build && ((x: number, z: number) => build.timeline.rise(build.t, x, z));
    parts.walls.apply(rise ? { rise, keep } : { keep });
    const pop =
      build &&
      ((i: number) => {
        const c = geometries.pieces[i]!.center;
        return build.timeline.piece(build.t, c.x, c.z);
      });
    for (const j of parts.joinery)
      j.apply({ open: doorValue, keep, ...(rise && pop ? { rise, pop } : {}) });
    for (const f of parts.floors)
      f.reveal.apply((i) => (build ? build.timeline.room(build.t, f.rooms[i]!.id) : 1));
  });

  // The ceiling is hidden from above (dollhouse) but shown, and casting the sun's shadow,
  // whenever the camera is below it, so eye-level views never see sunlight through the roof.
  const ceilingRef = useRef<Mesh>(null);
  useFrame((state) => {
    const m = ceilingRef.current;
    if (!m) return;
    const on = showCeiling || state.camera.position.y < floor.elevation + wallHeight;
    m.visible = on;
    m.castShadow = on;
  });

  const wallMaterials = useMemo(
    () => geometries.walls.materials.map((id) => wallMaterial(id)),
    [geometries],
  );
  const { solid, glass } = geometries;

  // What stands behind a wall or a door cannot be picked through it.
  const block = (e: ThreeEvent<PointerEvent>) => {
    if (useViewerStore.getState().mode !== "walk") e.stopPropagation();
  };
  const deselect = (e: ThreeEvent<MouseEvent>) => {
    if (useViewerStore.getState().mode === "walk" || e.delta > 4) return;
    e.stopPropagation();
    useFurnitureStore.getState().select(null);
  };
  /** A click on a door in the maket opens or closes it. */
  const onClick = (e: ThreeEvent<MouseEvent>) => {
    const { mode, photo, show } = useViewerStore.getState();
    if (mode === "walk" || photo || show || e.delta > 4 || !e.face) return;
    const label = vertexTags((e.object as Mesh).geometry)?.piece[e.face.a];
    const piece = label === undefined ? undefined : geometries.pieces[label];
    const door =
      piece?.openingId !== undefined &&
      geometries.pieces.some((p) => p.leaf && p.openingId === piece.openingId);
    if (!door) return;
    e.stopPropagation();
    moveDoor(piece.openingId!, doorTarget(piece.openingId!) > 0 ? 0 : 1);
  };
  return (
    <group position-y={floor.elevation} name={`floor-${floor.id}`}>
      <mesh
        geometry={geometries.walls.geometry}
        material={wallMaterials}
        name="duvarlar"
        onPointerDown={block}
        onClick={deselect}
        castShadow
        receiveShadow
      />
      <group name="dograma" onPointerDown={block} onClick={onClick}>
        {solid && (
          <mesh geometry={solid} material={joineryMaterial("solid")} castShadow receiveShadow />
        )}
        {glass.getAttribute("position").count > 0 && (
          <mesh geometry={glass} material={joineryMaterial("glass")} />
        )}
      </group>
      {geometries.floors.map((f) => (
        <mesh
          key={f.material}
          geometry={f.geometry}
          material={floorMaterial(f.material)}
          receiveShadow
        />
      ))}
      <mesh
        ref={ceilingRef}
        geometry={geometries.ceiling}
        material={ceilingMaterial()}
        visible={showCeiling}
        castShadow={showCeiling}
      />
    </group>
  );
}
