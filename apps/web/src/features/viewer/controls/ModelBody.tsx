import type { KinematicCharacterController } from "@dimforge/rapier3d-compat";
import type { ColliderBox } from "@ev3d/plan-core";
import {
  CapsuleCollider,
  CuboidCollider,
  Physics,
  RigidBody,
  TrimeshCollider,
  useRapier,
  type RapierCollider,
  type RapierRigidBody,
} from "@react-three/rapier";
import { useEffect, useRef, useState, type RefObject } from "react";
import { loadPlanModel, type LoadedModel, type ModelInfo } from "@/features/model/sceneModel";
import type { WalkSpawn } from "@/store/viewerStore";
import {
  CAPSULE_CENTER,
  CAPSULE_HALF_HEIGHT,
  configureController,
  PLAYER,
  walkFrame,
  type WalkBody,
} from "./playerPhysics";

interface ModelBodyProps {
  model: ModelInfo;
  /** Walls and furniture of the plan, on top of the model's own triangles. */
  boxes: readonly ColliderBox[];
  elevation: number;
  spawn: WalkSpawn;
  bodyRef: RefObject<WalkBody | null>;
}

/** The body in an imported 3D model, which may have steps, slopes and drops: a Rapier capsule. */
export default function ModelBody({ model, boxes, elevation, spawn, bodyRef }: ModelBodyProps) {
  const [mesh, setMesh] = useState<LoadedModel["collider"] | null>(null);
  useEffect(() => {
    let live = true;
    void loadPlanModel(model).then((m) => live && setMesh(m.collider));
    return () => {
      live = false;
    };
  }, [model]);
  return (
    <Physics gravity={[0, -PLAYER.gravity, 0]} timeStep={1 / 60}>
      <RigidBody type="fixed" colliders={false}>
        <CuboidCollider args={[200, 0.05, 200]} position={[0, elevation - 0.05, 0]} />
        {boxes.map((b, i) => (
          <CuboidCollider
            key={i}
            args={[b.halfExtents.x, b.halfExtents.y, b.halfExtents.z]}
            position={[b.center.x, b.center.y + elevation, b.center.z]}
            rotation={[0, b.rotationY, 0]}
          />
        ))}
        {mesh && <TrimeshCollider args={[mesh.vertices, mesh.indices]} />}
      </RigidBody>
      <Capsule elevation={elevation} spawn={spawn} bodyRef={bodyRef} />
    </Physics>
  );
}

function Capsule({
  elevation,
  spawn,
  bodyRef,
}: Pick<ModelBodyProps, "elevation" | "spawn" | "bodyRef">) {
  const rigid = useRef<RapierRigidBody>(null);
  const collider = useRef<RapierCollider>(null);
  const { world } = useRapier();
  const ground = elevation + CAPSULE_CENTER + PLAYER.skin;

  // Created in an effect (not useMemo) so StrictMode's mount/unmount/mount gets a live one.
  useEffect(() => {
    const controller: KinematicCharacterController = configureController(
      world.createCharacterController(PLAYER.skin),
    );
    const fall = { vy: 0 };
    const position = { x: spawn.x, y: ground, z: spawn.z };
    bodyRef.current = {
      level: false,
      position,
      move: (d, dt) =>
        rigid.current && collider.current
          ? walkFrame(world, controller, rigid.current, collider.current, position, d, fall, dt)
          : { x: 0, z: 0 },
      place: (x, z) => {
        Object.assign(position, { x, y: ground, z });
        fall.vy = 0;
        rigid.current?.setTranslation(position, true);
        world.propagateModifiedBodyPositionsToColliders();
      },
    };
    return () => {
      bodyRef.current = null;
      world.removeCharacterController(controller);
    };
  }, [world, spawn, ground, bodyRef]);

  return (
    <RigidBody
      ref={rigid}
      type="kinematicPosition"
      colliders={false}
      position={[spawn.x, ground, spawn.z]}
      enabledRotations={[false, false, false]}
    >
      <CapsuleCollider ref={collider} args={[CAPSULE_HALF_HEIGHT, PLAYER.radius]} />
    </RigidBody>
  );
}
