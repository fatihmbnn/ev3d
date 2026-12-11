import { Grid, OrbitControls } from "@react-three/drei";
import { Canvas } from "@react-three/fiber";

/** Placeholder scene for Faz 0: empty ground grid with orbit camera. */
export function EmptyScene() {
  return (
    <Canvas
      dpr={[1, 2]}
      gl={{ antialias: true, powerPreference: "high-performance" }}
      camera={{ fov: 50, near: 0.05, far: 200, position: [8, 8, 8] }}
    >
      <color attach="background" args={["#f4f4f5"]} />
      <hemisphereLight args={["#ffffff", "#d4d4d8", 1.5]} />
      <Grid
        infiniteGrid
        cellSize={0.5}
        sectionSize={5}
        cellColor="#d4d4d8"
        sectionColor="#a1a1aa"
        fadeDistance={60}
      />
      <axesHelper args={[1]} />
      <OrbitControls makeDefault target={[0, 0, 0]} />
    </Canvas>
  );
}
