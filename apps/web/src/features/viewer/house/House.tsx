import type { Floor } from "@ev3d/plan-core";
import { useFrame } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import type { Mesh } from "three";
import { buildBaseboardsGeometry, buildRoomSurface, buildWallsGeometry } from "./buildGeometry";
import { baseboardMaterial, ceilingMaterial, floorMaterial, wallMaterial } from "./materials";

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
    return {
      walls: buildWallsGeometry(floor),
      floors: [...byMaterial].map(([material, rooms]) => ({
        material,
        geometry: buildRoomSurface(rooms, floor.walls, 0, "up"),
      })),
      ceiling: buildRoomSurface(floor.rooms, floor.walls, wallHeight, "down"),
      baseboards: buildBaseboardsGeometry(floor),
    };
  }, [floor, wallHeight]);

  useEffect(
    () => () => {
      geometries.walls.dispose();
      geometries.ceiling.dispose();
      geometries.baseboards.dispose();
      for (const f of geometries.floors) f.geometry.dispose();
    },
    [geometries],
  );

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

  const wall = wallMaterial();
  return (
    <group position-y={floor.elevation} name={`floor-${floor.id}`}>
      <mesh geometry={geometries.walls} material={[wall, wall]} castShadow receiveShadow />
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
      <mesh geometry={geometries.baseboards} material={baseboardMaterial()} receiveShadow />
    </group>
  );
}
