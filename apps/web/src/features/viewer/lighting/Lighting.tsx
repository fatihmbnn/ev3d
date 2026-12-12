import type { Floor } from "@ev3d/plan-core";
import { Environment } from "@react-three/drei";
import { useFrame, useThree } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import {
  Object3D,
  type DirectionalLight,
  type Group,
  type HemisphereLight,
  type PointLight,
} from "three";
import { QUALITY_PROFILES } from "../quality/qualityProfiles";
import { lampMaterial, setGroundNight, setLampLevel } from "../house/materials";
import { useViewerStore } from "@/store/viewerStore";
import { roomLamps } from "./lamps";
import { lightingForTime } from "./sun";

/**
 * Scene exposure is set for daylight (sun ≈ 3). Real lamp candela would blow out the frame, so
 * lamps are scaled to give ≈ 1.5 at the floor under a 150 lx room lamp.
 */
const LAMP_EXPOSURE = 0.06;

/**
 * Photographic exposure: indoors (camera below the ceiling) a real camera opens up, so all
 * lights are scaled up; looking down on the dollhouse uses daylight exposure.
 */
export const INDOOR_EXPOSURE = 1.8;

interface LightingProps {
  floor: Floor;
  wallHeight: number;
  northAngle: number;
  planTimeOfDay: number;
  center: { x: number; z: number };
  /** Footprint size of the house (x, z extent, metres). */
  size: { x: number; z: number };
  /** Lamp fixtures are drawn only when the ceiling is visible (walk mode). */
  showFixtures: boolean;
}

/** HDRI environment, time-of-day sun with a fitted shadow camera, and ceiling lamps (doc §8.2). */
export function Lighting(props: LightingProps) {
  const { floor, wallHeight, northAngle, planTimeOfDay, center, size, showFixtures } = props;
  const quality = useViewerStore((s) => s.quality);
  const timeOverride = useViewerStore((s) => s.timeOfDay);
  const mode = useViewerStore((s) => s.mode);
  const invalidate = useThree((s) => s.invalidate);
  const profile = QUALITY_PROFILES[quality];
  const light = lightingForTime(timeOverride ?? planTimeOfDay, northAngle);
  const lamps = useMemo(() => roomLamps(floor.rooms, wallHeight), [floor.rooms, wallHeight]);

  // Shadow camera: an orthographic box around the house's bounding sphere, seen from the sun.
  const radius = Math.hypot(size.x, size.z, wallHeight) / 2 + 0.5;
  const distance = radius * 3;
  const sunPos: [number, number, number] = [
    center.x + light.sunDir.x * distance,
    light.sunDir.y * distance,
    center.z + light.sunDir.z * distance,
  ];

  const lamp = lampMaterial();
  useEffect(() => {
    setLampLevel(light.lampLevel);
    // Lamps cast no shadows and leak through walls; at night the ground is dark anyway.
    setGroundNight(light.sunIntensity === 0);
    invalidate();
  }, [light.lampLevel, light.sunIntensity, invalidate]);

  // The sun's target must live in the scene graph, or its world matrix never updates and the
  // shadow camera aims at the world origin instead of the house.
  const sunTarget = useMemo(() => new Object3D(), []);

  // Indoors the HDRI is not occluded by walls; tone it down when walking inside.
  const envIntensity = light.envIntensity * (mode === "walk" ? 0.4 : 0.6);
  const sunRef = useRef<DirectionalLight>(null);
  const hemiRef = useRef<HemisphereLight>(null);
  const lampsRef = useRef<Group>(null);
  const hemiIntensity = 0.6 * light.envIntensity;

  useFrame((state) => {
    const indoor = state.camera.position.y < floor.elevation + wallHeight;
    const e = indoor ? INDOOR_EXPOSURE : 1;
    if (sunRef.current) sunRef.current.intensity = light.sunIntensity * e;
    // The sky HDRI is not occluded by walls, so indoors it would light and reflect everywhere.
    // Inside, the warm hemisphere fill stands in for bounced light instead.
    if (hemiRef.current) hemiRef.current.intensity = hemiIntensity * (indoor ? 2.4 : 1);
    state.scene.environmentIntensity = envIntensity * (indoor ? 0.5 : 1);
    lampsRef.current?.children.forEach((g, i) => {
      const pl = g.children[0] as PointLight | undefined;
      const l = lamps[i];
      if (pl && l) pl.intensity = l.candela * light.lampLevel * LAMP_EXPOSURE * e;
    });
  });
  const biggestRoom = lamps.reduce<string | null>(
    (best, l) =>
      best === null || l.candela > lamps.find((x) => x.roomId === best)!.candela ? l.roomId : best,
    null,
  );

  return (
    <>
      <color attach="background" args={[light.skyColor]} />
      <Environment
        files={`/assets/hdri/sky_${profile.hdri}.hdr`}
        environmentIntensity={envIntensity}
        background={mode === "walk"}
        backgroundIntensity={light.envIntensity}
      />
      {/* Warm bounce light: the sky HDRI alone tints shaded walls blue. */}
      <hemisphereLight ref={hemiRef} args={["#fff3e2", "#cdbfa8", hemiIntensity]} />
      <directionalLight
        ref={sunRef}
        key={profile.shadowMapSize}
        target={sunTarget}
        castShadow={light.sunIntensity > 0}
        intensity={light.sunIntensity}
        color={light.sunColor}
        position={sunPos}
        shadow-mapSize={[profile.shadowMapSize, profile.shadowMapSize]}
        shadow-bias={-0.0005}
        shadow-normalBias={0.02}
        shadow-camera-left={-radius}
        shadow-camera-right={radius}
        shadow-camera-top={radius}
        shadow-camera-bottom={-radius}
        shadow-camera-near={distance - radius}
        shadow-camera-far={distance + radius}
      ></directionalLight>
      <primitive object={sunTarget} position={[center.x, 0, center.z]} />
      <group ref={lampsRef} position-y={floor.elevation}>
        {lamps.map((l) => (
          <group key={l.roomId} position={[l.x, l.y, l.z]}>
            <pointLight
              intensity={l.candela * light.lampLevel * LAMP_EXPOSURE}
              distance={l.distance}
              decay={2}
              color="#ffe3c0"
              castShadow={profile.lampShadows && light.lampsOn && l.roomId === biggestRoom}
              shadow-mapSize={[512, 512]}
              shadow-bias={-0.001}
            />
            <mesh position-y={0.1} material={lamp} visible={showFixtures}>
              <cylinderGeometry args={[0.18, 0.18, 0.03, 24]} />
            </mesh>
          </group>
        ))}
      </group>
    </>
  );
}
