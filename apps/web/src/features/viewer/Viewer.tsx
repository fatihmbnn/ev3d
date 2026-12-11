import { wallBounds, type Plan } from "@ev3d/plan-core";
import { Canvas } from "@react-three/fiber";
import { lazy, Suspense, useMemo } from "react";
import { AgXToneMapping } from "three";
import { useViewerStore } from "@/store/viewerStore";
import { cameraPose, MODE_FOV, type CameraPresetName } from "./cameraPresets";
import { CameraRig } from "./controls/CameraRig";
import { House } from "./house/House";
import { groundMaterial } from "./house/materials";

// Rapier (WASM) is loaded only when the user starts walking.
const WalkMode = lazy(() => import("./controls/WalkMode"));

interface ViewerProps {
  plan: Plan;
  /** Initial camera; defaults to the north-east dollhouse view. */
  cameraPreset?: CameraPresetName;
}

/** 3D view of a plan with maket (orbit), kuşbakışı (top) and gezinme (walk) modes. */
export function Viewer({ plan, cameraPreset = "maket-kd" }: ViewerProps) {
  const floor = plan.floors[0]!;
  const mode = useViewerStore((s) => s.mode);
  const walkReady = useViewerStore((s) => s.walkReady);
  const spawn = useViewerStore((s) => s.spawn);
  const setCanvas = useViewerStore((s) => s.setCanvas);

  const { center, span } = useMemo(() => {
    const { min, max } = wallBounds(floor.walls);
    return {
      center: { x: (min.x + max.x) / 2, z: (min.y + max.y) / 2 },
      span: Math.max(max.x - min.x, max.y - min.y, 4),
    };
  }, [floor.walls]);
  const pose = useMemo(() => cameraPose(floor, cameraPreset), [floor, cameraPreset]);
  const height = plan.settings.defaultWallHeight;

  return (
    <Canvas
      shadows="percentage"
      frameloop={mode === "walk" ? "always" : "demand"}
      dpr={[1, 2]}
      gl={{ antialias: true, powerPreference: "high-performance" }}
      camera={{ fov: MODE_FOV.orbit, near: 0.05, far: 400, position: pose.position }}
      onCreated={({ gl }) => {
        gl.toneMapping = AgXToneMapping;
        gl.toneMappingExposure = 1;
        setCanvas(gl.domElement);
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
      <House floor={floor} wallHeight={height} showCeiling={mode === "walk" && walkReady} />
      <mesh
        rotation-x={-Math.PI / 2}
        position={[center.x, -0.01, center.z]}
        material={groundMaterial()}
        receiveShadow
      >
        <planeGeometry args={[span * 6, span * 6]} />
      </mesh>
      <CameraRig floor={floor} initialPose={pose} span={span} />
      {mode === "walk" && spawn && (
        <Suspense fallback={null}>
          <WalkMode floor={floor} spawn={spawn} active={walkReady} />
        </Suspense>
      )}
    </Canvas>
  );
}
