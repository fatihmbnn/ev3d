import { wallBounds, type Plan } from "@ev3d/plan-core";
import { OrbitControls } from "@react-three/drei";
import { Canvas } from "@react-three/fiber";
import { useMemo } from "react";
import { AgXToneMapping } from "three";
import { cameraPose, type CameraPresetName } from "./cameraPresets";
import { House } from "./house/House";
import { groundMaterial } from "./house/materials";

interface ViewerProps {
  plan: Plan;
  /** Initial camera; defaults to the north-east dollhouse view. */
  cameraPreset?: CameraPresetName;
}

/** Dollhouse (maket) view of a plan: orbit camera, no ceilings, basic sun + sky light. */
export function Viewer({ plan, cameraPreset = "maket-kd" }: ViewerProps) {
  const floor = plan.floors[0]!;
  const view = useMemo(() => {
    const { min, max } = wallBounds(floor.walls);
    const center = { x: (min.x + max.x) / 2, z: (min.y + max.y) / 2 };
    const span = Math.max(max.x - min.x, max.y - min.y, 4);
    return { center, span };
  }, [floor.walls]);
  const { center, span } = view;
  const pose = useMemo(() => cameraPose(floor, cameraPreset), [floor, cameraPreset]);
  const height = plan.settings.defaultWallHeight;

  return (
    <Canvas
      shadows="percentage"
      frameloop="demand"
      dpr={[1, 2]}
      gl={{ antialias: true, powerPreference: "high-performance" }}
      camera={{ fov: 50, near: 0.05, far: 200, position: pose.position }}
      onCreated={({ gl }) => {
        gl.toneMapping = AgXToneMapping;
        gl.toneMappingExposure = 1;
      }}
    >
      <color attach="background" args={["#eef0f2"]} />
      <hemisphereLight args={["#ffffff", "#b9b4aa", 1.2]} />
      <directionalLight
        castShadow
        intensity={2.2}
        position={[center.x - span * 0.4, span * 1.2, center.z + span * 0.6]}
        shadow-mapSize={[2048, 2048]}
        shadow-bias={-0.0005}
        shadow-normalBias={0.02}
        shadow-camera-left={-span}
        shadow-camera-right={span}
        shadow-camera-top={span}
        shadow-camera-bottom={-span}
        shadow-camera-near={0.5}
        shadow-camera-far={span * 4}
      >
        <object3D attach="target" position={[center.x, 0, center.z]} />
      </directionalLight>
      <House floor={floor} wallHeight={height} />
      <mesh
        rotation-x={-Math.PI / 2}
        position={[center.x, -0.01, center.z]}
        material={groundMaterial()}
        receiveShadow
      >
        <planeGeometry args={[span * 6, span * 6]} />
      </mesh>
      <OrbitControls
        makeDefault
        target={pose.target}
        maxPolarAngle={Math.PI / 2 - 0.05}
        minDistance={0.5}
        maxDistance={span * 4}
      />
    </Canvas>
  );
}
