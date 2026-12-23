import type { Floor } from "@ev3d/plan-core";
import { useFrame } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import type { Mesh } from "three";
import {
  buildBaseboardsGeometry,
  buildRoomSurface,
  buildWallsGeometry,
  thresholdStrips,
} from "./buildGeometry";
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
    const { white, dark, glass } = buildJoinery(floor).geometries;
    const baseboard = buildBaseboardsGeometry(floor);
    const solid = solidJoinery({ white, dark, baseboard });
    for (const g of [white, dark, baseboard]) g.dispose();
    return {
      walls: buildWallsGeometry(floor),
      floors: [...byMaterial].map(([material, rooms]) => ({
        material,
        geometry: buildRoomSurface(
          rooms,
          floor.walls,
          0,
          "up",
          strips.filter((s) => rooms.some((r) => r.id === s.roomId)).map((s) => s.polygon),
        ),
      })),
      ceiling: buildRoomSurface(indoor, floor.walls, wallHeight, "down", [], false),
      solid,
      glass,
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
