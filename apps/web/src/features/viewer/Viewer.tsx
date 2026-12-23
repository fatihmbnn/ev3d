import { floorBounds, type Plan } from "@ev3d/plan-core";
import { PerformanceMonitor } from "@react-three/drei";
import { Canvas, useThree } from "@react-three/fiber";
import { lazy, Suspense, useEffect, useMemo } from "react";
import { AgXToneMapping } from "three";
import { withFinishes } from "@/features/decor/decor";
import { CaptureHook } from "@/features/export/screenshot";
import { FurnitureLayer } from "@/features/furniture/FurnitureLayer";
import { useFurnitureStore } from "@/features/furniture/furnitureStore";
import { ModelHouse } from "@/features/model/ModelHouse";
import { useViewerStore } from "@/store/viewerStore";
import { cameraPose, MODE_FOV, type CameraPose, type CameraPresetName } from "./cameraPresets";
import { BuildupDirector } from "./buildup/BuildupDirector";
import { SketchPaper } from "./buildup/SketchPaper";
import { CameraRig } from "./controls/CameraRig";
import { House } from "./house/House";
import { PlanPaper } from "./house/PlanPaper";
import { FpsMeter } from "./FpsMeter";
import { groundMaterial, onTexturesLoaded } from "./house/materials";
import { initTextureLibrary } from "./house/textureLibrary";
import { Lighting } from "./lighting/Lighting";
import { Precompile } from "./Precompile";
import { TourDirector } from "./tour/TourDirector";
import { fpsBounds, QUALITY_PROFILES } from "./quality/qualityProfiles";

// Rapier (WASM) is loaded only when the user starts walking.
const WalkMode = lazy(() => import("./controls/WalkMode"));
// postprocessing + N8AO are a separate chunk; the scene renders without them until they arrive.
const Effects = lazy(() => import("./Effects"));
// The path tracer (three-gpu-pathtracer + BVH) loads only for a photo.
const PhotoTracer = lazy(() => import("@/features/photo/PhotoTracer"));

interface ViewerProps {
  plan: Plan;
  /** Initial camera; defaults to the north-east dollhouse view. */
  cameraPreset?: CameraPresetName;
  /** Saved orbit view; a camera preset from the URL wins. */
  initialPose?: CameraPose;
}

/** 3D view of a plan with maket (orbit), kuşbakışı (top) and gezinme (walk) modes. */
export function Viewer({ plan, cameraPreset, initialPose }: ViewerProps) {
  const floor = plan.floors[0]!;
  const mode = useViewerStore((s) => s.mode);
  const walkReady = useViewerStore((s) => s.walkReady);
  const spawn = useViewerStore((s) => s.spawn);
  const setCanvas = useViewerStore((s) => s.setCanvas);
  const quality = useViewerStore((s) => s.quality);
  const declineQuality = useViewerStore((s) => s.declineQuality);
  const qa = useViewerStore((s) => s.qa);
  const stats = useViewerStore((s) => s.stats);
  const photo = useViewerStore((s) => s.photo);
  const show = useViewerStore((s) => s.show);
  const videoDpr = useViewerStore((s) => s.videoDpr);

  const { center, span, size } = useMemo(() => {
    const { min, max } = floorBounds(floor);
    return {
      center: { x: (min.x + max.x) / 2, z: (min.y + max.y) / 2 },
      span: Math.max(max.x - min.x, max.y - min.y, 4),
      size: { x: max.x - min.x, z: max.y - min.y },
    };
  }, [floor]);
  const pose = useMemo(
    () =>
      !cameraPreset && initialPose ? initialPose : cameraPose(floor, cameraPreset ?? "maket-kd"),
    [floor, cameraPreset, initialPose],
  );
  const height = plan.settings.defaultWallHeight;
  // Only the house is rebuilt in another decor style: the camera must not start over.
  const finishes = useFurnitureStore((s) => s.finishes);
  const dressed = useMemo(() => withFinishes(floor, finishes), [floor, finishes]);

  return (
    <Canvas
      shadows="percentage"
      frameloop={mode === "walk" || stats || photo || show ? "always" : "demand"}
      dpr={videoDpr ?? [1, QUALITY_PROFILES[quality].dpr]}
      // SMAA in the composer replaces MSAA.
      gl={{ antialias: false, powerPreference: "high-performance" }}
      data-testid="scene-canvas"
      camera={{ fov: MODE_FOV.orbit, near: 0.05, far: 400, position: pose.position }}
      onPointerMissed={(e) => {
        if (mode !== "walk" && e.button === 0) useFurnitureStore.getState().select(null);
      }}
      onCreated={({ gl }) => {
        gl.toneMapping = AgXToneMapping;
        gl.toneMappingExposure = 1.25;
        initTextureLibrary(gl);
        setCanvas(gl.domElement);
      }}
    >
      <Lighting
        floor={floor}
        wallHeight={height}
        northAngle={plan.settings.northAngle}
        planTimeOfDay={plan.settings.timeOfDay}
        center={center}
        size={size}
        showFixtures={mode === "walk" && walkReady}
      />
      {!qa && !photo && !show && (
        <PerformanceMonitor bounds={fpsBounds} onDecline={declineQuality} flipflops={3} />
      )}
      {stats && <FpsMeter />}
      <TextureInvalidator />
      <Precompile />
      {/* Everything under "ev3d-export" is the house: GLB export and photo mode use it. */}
      <group name="ev3d-export">
        {plan.source.model ? (
          <ModelHouse info={plan.source.model} />
        ) : (
          <House floor={dressed} wallHeight={height} showCeiling={mode === "walk" && walkReady} />
        )}
        <FurnitureLayer
          floor={floor}
          wallHeight={height}
          editable={mode !== "walk" && !qa && !photo && !show}
        />
      </group>
      {!photo && mode !== "walk" && <PlanPaper source={plan.source} />}
      {show === "buildup" && !plan.source.backgroundImage && <SketchPaper floor={floor} />}
      <mesh
        rotation-x={-Math.PI / 2}
        position={[center.x, -0.04, center.z]}
        material={groundMaterial()}
        receiveShadow
      >
        <circleGeometry args={[span * 8, 64]} />
      </mesh>
      <Suspense fallback={null}>{photo ? <PhotoTracer /> : <Effects />}</Suspense>
      <CameraRig floor={floor} initialPose={pose} span={span} />
      {show === "buildup" && <BuildupDirector floor={floor} />}
      {show === "tour" && <TourDirector floor={floor} />}
      <CaptureHook />
      {mode === "walk" && spawn && !show && (
        <Suspense fallback={null}>
          <WalkMode floor={floor} spawn={spawn} active={walkReady} model={plan.source.model} />
        </Suspense>
      )}
    </Canvas>
  );
}

/** Re-renders the on-demand canvas when KTX2 textures finish loading. */
function TextureInvalidator() {
  const invalidate = useThree((s) => s.invalidate);
  useEffect(() => {
    const off = onTexturesLoaded(() => invalidate());
    return () => {
      off();
    };
  }, [invalidate]);
  return null;
}
