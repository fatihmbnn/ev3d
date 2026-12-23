import { labelPoint, type Floor } from "@ev3d/plan-core";
import { useFrame } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import type { Mesh } from "three";
import {
  buildBaseboardsGeometry,
  buildRoomSurface,
  buildWallsGeometry,
  thresholdStrips,
} from "./buildGeometry";
import { buildupNow } from "../buildup/buildup";
import { Deformer, FloorReveal } from "./deform";
import { buildJoinery, solidJoinery } from "./joinery";
import { ceilingMaterial, floorMaterial, joineryMaterial, wallMaterial } from "./materials";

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
    const { white, dark, glass } = joinery.geometries;
    const baseboard = buildBaseboardsGeometry(floor);
    const solid = solidJoinery({ white, dark, baseboard });
    for (const g of [white, dark, baseboard]) g.dispose();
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
  const moved = useRef(false);
  useFrame(() => {
    const build = buildupNow();
    if (!build && !moved.current) return;
    // One more pass after the last frame puts everything exactly in its place.
    moved.current = !!build;
    const rise = build && ((x: number, z: number) => build.timeline.rise(build.t, x, z));
    parts.walls.apply(rise ? { rise } : {});
    const pop =
      build &&
      ((i: number) => {
        const c = geometries.pieces[i]!.center;
        return build.timeline.piece(build.t, c.x, c.z);
      });
    for (const j of parts.joinery) j.apply(rise && pop ? { rise, pop } : {});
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
  return (
    <group position-y={floor.elevation} name={`floor-${floor.id}`}>
      <mesh
        geometry={geometries.walls.geometry}
        material={wallMaterials}
        name="duvarlar"
        castShadow
        receiveShadow
      />
      <group name="dograma">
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
